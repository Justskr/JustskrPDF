import { PDFDocument, degrees } from 'pdf-lib'
import type { PDFImage, PDFPage } from 'pdf-lib'
import fs from 'node:fs/promises'
import path from 'node:path'
import { sniffImageType, isPdfHeader, getBaseName } from '../../src/shared/fileTypes'
import { orientationSwapsAxes, readJpegOrientation } from '../../src/shared/exif'
import { displayedSize, fitRect, orientedDraw, resolvePaperSize } from '../../src/shared/pageFit'
import type {
  MergeOptions,
  MergeRequest,
  MergeResult,
  ApplyEditsRequest,
  ApplyEditsResult,
  PageSpec,
  SplitRequest,
  SplitResult,
  BuildTempRequest,
  BuildTempResult
} from '../../src/shared/types'
import { convertOfficeToPdf } from './office'
import { createTempFile, createTempDir } from './temp'

type ProgressReporter = (progress: { percent: number; message: string; index?: number }) => void

const MAX_PAGE_SIDE = 14000

function errorText(err: unknown): string {
  if (err instanceof Error) return err.message
  return String(err)
}

/** 把 pdf-lib 的英文错误翻译成用户能看懂的中文 */
function describePdfError(err: unknown): string {
  const raw = errorText(err)
  if (/encrypt/i.test(raw)) return '该 PDF 已加密（需要密码），请先解除密码保护'
  if (/not a pdf|invalid pdf|Failed to parse|No PDF header|trailer/i.test(raw)) return '文件已损坏或不是有效的 PDF'
  return raw
}

export async function loadSourcePdf(filePath: string): Promise<PDFDocument> {
  let bytes: Buffer
  try {
    bytes = await fs.readFile(filePath)
  } catch {
    throw new Error('文件不存在或无法读取')
  }
  if (bytes.length === 0) throw new Error('文件是空的（0 字节）')
  if (!isPdfHeader(bytes)) throw new Error('文件已损坏或不是有效的 PDF')
  try {
    return await PDFDocument.load(bytes, { updateMetadata: false, ignoreEncryption: false })
  } catch (err) {
    throw new Error(describePdfError(err))
  }
}

async function loadImageInto(doc: PDFDocument, filePath: string): Promise<{ image: PDFImage; orientation: number }> {
  const bytes = await fs.readFile(filePath)
  if (bytes.length === 0) throw new Error('图片文件是空的（0 字节）')
  const type = sniffImageType(bytes)
  if (!type) throw new Error('图片内容无法识别，仅支持 PNG / JPG（请确认后缀与真实格式一致）')
  try {
    if (type === 'png') {
      return { image: await doc.embedPng(bytes), orientation: 1 }
    }
    // 手机照片常带 EXIF 方向标记，必须按标记排版，否则会横躺
    return { image: await doc.embedJpg(bytes), orientation: readJpegOrientation(bytes) }
  } catch (err) {
    throw new Error(`图片解码失败：${errorText(err)}（CMYK 等特殊色彩空间的 JPEG 暂不支持，请转存为 PNG 或 RGB JPEG）`)
  }
}

/** EXIF 方向值 → PDF 页面旋转语义 */
function exifToRotation(orientation: number): number {
  if (orientation === 3) return 180
  if (orientation === 6) return 90
  if (orientation === 8) return 270
  return 0
}

/**
 * 按 EXIF 方向把图片画进给定矩形。
 * 定位计算与“统一纸张”时画嵌入页共用 orientedDraw，避免两套旋转逻辑走偏。
 */
function drawImageOriented(
  page: PDFPage,
  image: PDFImage,
  x: number,
  y: number,
  width: number,
  height: number,
  orientation: number
): void {
  const placement = orientedDraw({ x, y, width, height }, exifToRotation(orientation))
  page.drawImage(image, {
    x: placement.x,
    y: placement.y,
    width: placement.width,
    height: placement.height,
    rotate: degrees(placement.rotate)
  })
}

/**
 * 图片按 96 DPI 折算成页面（页面尺寸 = 转正后的图片尺寸）。
 * 统一纸张由后续的 unifyPageSize 处理，这样图片、PDF、Office 走同一套缩放规则。
 */
async function appendImagePage(doc: PDFDocument, filePath: string): Promise<void> {
  const { image, orientation } = await loadImageInto(doc, filePath)
  let imgW = (image.width * 72) / 96
  let imgH = (image.height * 72) / 96
  if (orientationSwapsAxes(orientation)) {
    const swapped = imgW
    imgW = imgH
    imgH = swapped
  }
  const shrink = Math.min(1, MAX_PAGE_SIDE / Math.max(imgW, imgH))
  imgW *= shrink
  imgH *= shrink

  const page = doc.addPage([imgW, imgH])
  drawImageOriented(page, image, 0, 0, imgW, imgH, orientation)
}

async function appendPdfPages(target: PDFDocument, filePath: string): Promise<number> {
  const source = await loadSourcePdf(filePath)
  const indices = source.getPageIndices()
  if (indices.length === 0) throw new Error('该 PDF 没有可用的页面')
  const pages = await target.copyPages(source, indices)
  for (const page of pages) target.addPage(page)
  return pages.length
}

/** 把界面上传来的选项收敛成可信值（IPC 入参一律当不可信数据） */
function normalizeMergeOptions(raw: MergeOptions | undefined): MergeOptions {
  const paper = raw?.paper === 'a4' ? 'a4' : 'original'
  const orientation = raw?.orientation === 'portrait' || raw?.orientation === 'landscape'
    ? raw.orientation
    : 'auto'
  const marginMm = Number.isFinite(raw?.marginMm)
    ? Math.min(30, Math.max(0, Math.round(raw!.marginMm)))
    : 10
  return { paper, orientation, marginMm }
}

/**
 * 把已合成的文档统一到 A4：每一页等比缩放到纸面内并居中。
 * 已经是目标尺寸且没有边距的页面直接复制，保留原页面对象（链接、注释等不丢）。
 */
async function unifyPageSize(
  source: PDFDocument,
  options: MergeOptions,
  report?: ProgressReporter
): Promise<PDFDocument> {
  const pages = source.getPages()
  if (pages.length === 0) return source

  const firstBox = pages[0].getCropBox()
  const paper = resolvePaperSize(
    options.orientation,
    displayedSize({ width: firstBox.width, height: firstBox.height }, pages[0].getRotation().angle)
  )
  const out = await PDFDocument.create()
  out.setProducer('JustskrPDF')
  out.setCreator('JustskrPDF')
  const total = pages.length

  for (let index = 0; index < total; index++) {
    const page = pages[index]
    // 用裁剪框而不是整个 MediaBox：与阅读器看到的可视区域一致
    const box = page.getCropBox()
    const rotation = page.getRotation().angle
    const displayed = displayedSize({ width: box.width, height: box.height }, rotation)
    const sameSize = Math.abs(displayed.width - paper.width) < 0.5 &&
      Math.abs(displayed.height - paper.height) < 0.5

    if (sameSize && options.marginMm === 0) {
      const [copy] = await out.copyPages(source, [index])
      out.addPage(copy)
    } else {
      const target = out.addPage([paper.width, paper.height])
      const rect = fitRect(displayed, paper, options.marginMm)
      try {
        const embedded = await out.embedPage(page, {
          left: box.x,
          bottom: box.y,
          right: box.x + box.width,
          top: box.y + box.height
        })
        const placement = orientedDraw(rect, rotation)
        target.drawPage(embedded, {
          x: placement.x,
          y: placement.y,
          width: placement.width,
          height: placement.height,
          rotate: degrees(placement.rotate)
        })
      } catch (err) {
        // 空白页没有内容流，embedPage 会报错；保留空白目标页即可
        if (!/content/i.test(errorText(err))) throw err
      }
    }

    if (index % 10 === 0 || index === total - 1) {
      report?.({
        percent: 85 + Math.round(((index + 1) / total) * 15),
        message: `正在统一页面尺寸 ${index + 1}/${total}`
      })
    }
  }
  return out
}

/** 合并 / 创建 PDF 的主流程 */
export async function mergePdfs(request: MergeRequest, report?: ProgressReporter): Promise<MergeResult> {
  try {
    if (!request || !Array.isArray(request.files) || request.files.length === 0) {
      return { ok: false, error: '请先添加要合并的文件' }
    }
    if (!request.outputPath || !/\.pdf$/i.test(request.outputPath)) {
      return { ok: false, error: '保存路径必须以 .pdf 结尾' }
    }

    const outputKey = path.resolve(request.outputPath).toLowerCase()
    const overwritesSource = request.files.some(
      (file) => typeof file?.path === 'string' && path.resolve(file.path).toLowerCase() === outputKey
    )
    if (overwritesSource) {
      return { ok: false, error: '输出文件不能与已添加的源文件同名，请换一个文件名' }
    }

    const options = normalizeMergeOptions(request.options)
    const doc = await PDFDocument.create()
    doc.setProducer('JustskrPDF')
    doc.setCreator('JustskrPDF')
    const warnings: string[] = []
    const total = request.files.length

    for (let i = 0; i < total; i++) {
      const file = request.files[i]
      const name = getBaseName(file.path)
      const basePercent = Math.round((i / total) * 80)
      report?.({ percent: basePercent, message: `正在处理 ${name}`, index: i })

      try {
        if (file.kind === 'pdf') {
          await appendPdfPages(doc, file.path)
        } else if (file.kind === 'image') {
          await appendImagePage(doc, file.path)
        } else if (file.kind === 'office') {
          const conversion = await convertOfficeToPdf(file.path)
          if (conversion.warning) warnings.push(`${name}：${conversion.warning}`)
          await appendPdfPages(doc, conversion.pdfPath)
        } else {
          throw new Error('不支持的文件类型')
        }
      } catch (err) {
        return { ok: false, error: `处理「${name}」失败：${errorText(err)}` }
      }
    }

    if (doc.getPageCount() === 0) {
      return { ok: false, error: '没有可输出的页面' }
    }

    report?.({ percent: 85, message: '正在统一页面尺寸' })
    const finalDoc = options.paper === 'a4' ? await unifyPageSize(doc, options, report) : doc
    const bytes = await finalDoc.save()
    await fs.mkdir(path.dirname(request.outputPath), { recursive: true })
    await fs.writeFile(request.outputPath, bytes)
    report?.({ percent: 100, message: '合并完成' })
    return { ok: true, outputPath: request.outputPath, pageCount: finalDoc.getPageCount(), warnings }
  } catch (err) {
    return { ok: false, error: `合并失败：${errorText(err)}` }
  }
}

function assertPages(pages: PageSpec[], sourcePageCount: number): void {
  if (!Array.isArray(pages) || pages.length === 0) {
    throw new Error('至少需要保留 1 页')
  }
  pages.forEach((spec, index) => {
    if (!Number.isInteger(spec.sourceIndex) || spec.sourceIndex < 0 || spec.sourceIndex >= sourcePageCount) {
      throw new Error(`第 ${index + 1} 个输出页面的来源页码无效`)
    }
    if (!Number.isFinite(spec.rotation)) {
      throw new Error(`第 ${index + 1} 个输出页面的旋转角度无效`)
    }
  })
}

/** 按页面清单重建 PDF（供另存为、提取、拆分、打印预览复用） */
export async function composePdfFromSpecs(sourcePath: string, pages: PageSpec[]): Promise<PDFDocument> {
  const source = await loadSourcePdf(sourcePath)
  assertPages(pages, source.getPageCount())
  const out = await PDFDocument.create()
  out.setProducer('JustskrPDF')
  out.setCreator('JustskrPDF')
  for (const spec of pages) {
    const [page] = await out.copyPages(source, [spec.sourceIndex])
    const base = page.getRotation().angle
    const next = ((base + Math.round(spec.rotation) % 360) % 360 + 360) % 360
    page.setRotation(degrees(next))
    out.addPage(page)
  }
  return out
}

export async function applyEdits(request: ApplyEditsRequest): Promise<ApplyEditsResult> {
  try {
    if (!request?.outputPath || !/\.pdf$/i.test(request.outputPath)) {
      return { ok: false, error: '保存路径必须以 .pdf 结尾' }
    }
    if (path.resolve(request.outputPath).toLowerCase() === path.resolve(request.sourcePath).toLowerCase()) {
      return { ok: false, error: '不能在原文件上直接保存修改，请另选一个文件名' }
    }
    const doc = await composePdfFromSpecs(request.sourcePath, request.pages)
    const bytes = await doc.save()
    await fs.mkdir(path.dirname(request.outputPath), { recursive: true })
    await fs.writeFile(request.outputPath, bytes)
    return { ok: true, outputPath: request.outputPath, pageCount: doc.getPageCount() }
  } catch (err) {
    return { ok: false, error: `保存失败：${errorText(err)}` }
  }
}

async function uniquePath(dir: string, base: string): Promise<string> {
  let candidate = path.join(dir, `${base}.pdf`)
  let counter = 2
  while (true) {
    try {
      await fs.access(candidate)
      candidate = path.join(dir, `${base}-${counter}.pdf`)
      counter += 1
    } catch {
      return candidate
    }
  }
}

export async function splitPdf(request: SplitRequest): Promise<SplitResult> {
  try {
    if (!Array.isArray(request.pages) || request.pages.length === 0) {
      return { ok: false, error: '没有可拆分的页面' }
    }
    const stat = await fs.stat(request.outputDir).catch(() => null)
    if (!stat || !stat.isDirectory()) return { ok: false, error: '保存文件夹不存在' }
    const source = await loadSourcePdf(request.sourcePath)
    assertPages(request.pages, source.getPageCount())
    const baseName = (request.baseName || 'document').replace(/[\\/:*?"<>|]/g, '_')
    const dir = await createTempDir('split')
    const files: string[] = []

    for (let index = 0; index < request.pages.length; index++) {
      const spec = request.pages[index]
      const out = await PDFDocument.create()
      const [page] = await out.copyPages(source, [spec.sourceIndex])
      const base = page.getRotation().angle
      page.setRotation(degrees((((base + spec.rotation) % 360) + 360) % 360))
      out.addPage(page)
      const tempPath = path.join(dir, `page-${index}.pdf`)
      await fs.writeFile(tempPath, await out.save())
      const target = await uniquePath(request.outputDir, `${baseName}_第${index + 1}页`)
      await fs.copyFile(tempPath, target)
      files.push(target)
    }
    return { ok: true, files }
  } catch (err) {
    return { ok: false, error: `拆分失败：${errorText(err)}` }
  }
}

export async function buildTempPdf(request: BuildTempRequest): Promise<BuildTempResult> {
  try {
    const doc = await composePdfFromSpecs(request.sourcePath, request.pages)
    const target = await createTempFile('preview', 'pdf')
    await fs.writeFile(target, await doc.save())
    return { ok: true, path: target }
  } catch (err) {
    return { ok: false, error: `生成预览失败：${errorText(err)}` }
  }
}
