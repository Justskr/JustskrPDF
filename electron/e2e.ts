import fs from 'node:fs/promises'
import path from 'node:path'
import zlib from 'node:zlib'
import { PDFDocument, degrees } from 'pdf-lib'
import { createTempDir } from './services/temp'
import { mergePdfs, applyEdits, splitPdf, buildTempPdf, loadSourcePdf } from './services/pdfService'
import { buildPrintHtml, validatePrintPages } from './services/print'
import { BrowserWindow } from 'electron'
import { htmlToPdf, waitForAssets } from './services/htmlPdf'
import { findLibreOffice, pptxToPdf, xlsxToPdf, wrapHtml } from './services/office'

interface CaseResult {
  name: string
  ok: boolean
  detail: string
}

const results: CaseResult[] = []

function check(name: string, condition: boolean, detail: string): void {
  results.push({ name, ok: condition, detail })
}

// ---------- 仅供自检使用的极小 PNG 生成器 ----------
let crcTable: Int32Array | null = null
function crc32(buffer: Buffer): number {
  if (!crcTable) {
    crcTable = new Int32Array(256)
    for (let n = 0; n < 256; n++) {
      let c = n
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
      crcTable[n] = c
    }
  }
  let crc = -1
  for (let i = 0; i < buffer.length; i++) {
    crc = (crc >>> 8) ^ crcTable[(crc ^ buffer[i]) & 0xff]
  }
  return (crc ^ -1) >>> 0
}

function pngChunk(type: string, data: Buffer): Buffer {
  const length = Buffer.alloc(4)
  length.writeUInt32BE(data.length, 0)
  const typeBuf = Buffer.from(type, 'ascii')
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0)
  return Buffer.concat([length, typeBuf, data, crc])
}

export function makeTestPng(width: number, height: number, color: [number, number, number]): Buffer {
  const raw = Buffer.alloc((width * 3 + 1) * height)
  for (let y = 0; y < height; y++) {
    const rowStart = y * (width * 3 + 1)
    raw[rowStart] = 0
    for (let x = 0; x < width; x++) {
      const p = rowStart + 1 + x * 3
      raw[p] = color[0]
      raw[p + 1] = color[1]
      raw[p + 2] = color[2]
    }
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0)
  ihdr.writeUInt32BE(height, 4)
  ihdr[8] = 8 // bit depth
  ihdr[9] = 2 // color type: truecolor
  ihdr[10] = 0
  ihdr[11] = 0
  ihdr[12] = 0
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', zlib.deflateSync(raw)),
    pngChunk('IEND', Buffer.alloc(0))
  ])
}

/** 用 Chromium 画布生成一张真实可解码的 JPEG（自检里需要真 JPEG 才能验证 EXIF 分支） */
async function makeTestJpeg(width: number, height: number): Promise<Buffer> {
  const win = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true } })
  try {
    await win.loadURL('about:blank')
    const dataUrl = (await win.webContents.executeJavaScript(`(() => {
      const c = document.createElement('canvas')
      c.width = ${width}
      c.height = ${height}
      const ctx = c.getContext('2d')
      ctx.fillStyle = '#ffffff'
      ctx.fillRect(0, 0, ${width}, ${height})
      ctx.fillStyle = '#e11d48'
      ctx.fillRect(0, 0, ${Math.max(1, Math.round(width / 4))}, ${Math.max(1, Math.round(height / 3))})
      ctx.fillStyle = '#2563eb'
      ctx.fillRect(${Math.round(width * 0.75)}, ${Math.round(height * 0.66)}, ${Math.max(1, Math.round(width / 4))}, ${Math.max(1, Math.round(height / 3))})
      return c.toDataURL('image/jpeg', 0.9)
    })()`)) as string
    return Buffer.from(dataUrl.split(',')[1], 'base64')
  } finally {
    if (!win.isDestroyed()) win.destroy()
  }
}

/** 往 JPEG 里插入只含方向字段的 APP1/EXIF 段，模拟手机照片 */
function injectJpegOrientation(jpeg: Buffer, orientation: number): Buffer {
  const tiff = Buffer.alloc(8 + 2 + 12 + 4)
  tiff.write('II', 0, 'latin1')
  tiff.writeUInt16LE(42, 2)
  tiff.writeUInt32LE(8, 4)
  tiff.writeUInt16LE(1, 8)
  tiff.writeUInt16LE(0x0112, 10)
  tiff.writeUInt16LE(3, 12)
  tiff.writeUInt32LE(1, 14)
  tiff.writeUInt16LE(orientation, 18)
  tiff.writeUInt32LE(0, 22)

  const payload = Buffer.concat([Buffer.from([0x45, 0x78, 0x69, 0x66, 0x00, 0x00]), tiff])
  const head = Buffer.alloc(4)
  head[0] = 0xff
  head[1] = 0xe1
  head.writeUInt16BE(payload.length + 2, 2)
  return Buffer.concat([jpeg.subarray(0, 2), head, payload, jpeg.subarray(2)])
}

async function makePdf(filePath: string, pageCount: number, width: number, height: number, title: string): Promise<void> {
  const doc = await PDFDocument.create()
  for (let i = 0; i < pageCount; i++) {
    const page = doc.addPage([width, height])
    page.drawText(`${title} - page ${i + 1}`, { x: 40, y: height - 60, size: 18 })
  }
  await fs.writeFile(filePath, await doc.save())
}

async function makeDocx(filePath: string): Promise<void> {
  const JSZip = require('jszip') as typeof import('jszip')
  const zip = new JSZip()
  zip.file(
    '[Content_Types].xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>`
  )
  zip.file(
    '_rels/.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`
  )
  zip.file(
    'word/document.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>
<w:p><w:r><w:t>JustskrPDF 自检文档</w:t></w:r></w:p>
<w:p><w:r><w:t>这一行用于验证 DOCX 转换流程是否可用。</w:t></w:r></w:p>
</w:body></w:document>`
  )
  const buffer = await zip.generateAsync({ type: 'nodebuffer' })
  await fs.writeFile(filePath, buffer)
}

/** 在 Electron 主进程内跑一遍核心流程，用于交付前的自动化验收 */
export async function runSelfTest(): Promise<number> {
  const dir = await createTempDir('e2e')
  const libreOffice = await findLibreOffice()
  console.log(`[e2e] 临时目录：${dir}`)
  console.log(`[e2e] LibreOffice：${libreOffice ?? '未安装（将使用内置近似转换）'}`)

  const pdfA = path.join(dir, 'a.pdf')
  const pdfB = path.join(dir, 'b.pdf')
  const png = path.join(dir, 'photo.png')
  const docx = path.join(dir, 'letter.docx')
  const broken = path.join(dir, 'broken.pdf')
  const merged = path.join(dir, 'merged.pdf')

  await makePdf(pdfA, 2, 400, 600, 'Doc A')
  await makePdf(pdfB, 3, 300, 400, 'Doc B')
  await fs.writeFile(png, makeTestPng(320, 200, [37, 99, 235]))
  await makeDocx(docx)
  await fs.writeFile(broken, 'this is definitely not a pdf file', 'utf8')

  // 1) 合并：PDF + 图片 + PDF，统一 A4 后每页尺寸一致
  const mergeResult = await mergePdfs({
    files: [
      { path: pdfA, kind: 'pdf' },
      { path: png, kind: 'image' },
      { path: pdfB, kind: 'pdf' }
    ],
    outputPath: merged,
    options: { paper: 'a4', orientation: 'portrait', marginMm: 10 }
  })
  const mergedDoc = mergeResult.ok ? await loadSourcePdf(merged) : null
  check(
    '合并 PDF + 图片，页数与顺序正确',
    mergeResult.ok && mergeResult.pageCount === 6 && mergedDoc?.getPageCount() === 6,
    mergeResult.ok ? `输出 ${mergeResult.pageCount} 页` : mergeResult.error
  )

  if (mergedDoc) {
    const sizes = mergedDoc.getPages().map((page) => {
      const { width, height } = page.getSize()
      return `${Math.round(width)}x${Math.round(height)}`
    })
    check(
      '统一 A4 后所有来源页面尺寸一致',
      sizes.length === 6 && sizes.every((size) => size === '595x842'),
      sizes.join(' / ')
    )
  }

  // 1b) 保留原尺寸时，各来源仍保持自己的页面尺寸
  const originalPath = path.join(dir, 'original-sizes.pdf')
  const originalResult = await mergePdfs({
    files: [
      { path: pdfA, kind: 'pdf' },
      { path: png, kind: 'image' },
      { path: pdfB, kind: 'pdf' }
    ],
    outputPath: originalPath,
    options: { paper: 'original', orientation: 'auto', marginMm: 10 }
  })
  const originalDoc = originalResult.ok ? await loadSourcePdf(originalPath) : null
  const originalSizes = originalDoc?.getPages().map((page) => {
    const { width, height } = page.getSize()
    return `${Math.round(width)}x${Math.round(height)}`
  }) ?? []
  check(
    '保留原尺寸时各来源页面尺寸不变',
    originalResult.ok &&
      originalSizes[0] === '400x600' &&
      originalSizes[2] === '240x150' &&
      originalSizes[5] === '300x400',
    originalSizes.join(' / ')
  )

  // 1c) 带页面旋转的源文件在统一纸张时按“显示方向”缩放
  const rotatedPdf = path.join(dir, 'rotated.pdf')
  const rotatedDoc = await PDFDocument.create()
  const rotatedPage = rotatedDoc.addPage([400, 300])
  rotatedPage.drawText('rotated source', { x: 20, y: 20, size: 12 })
  rotatedPage.setRotation(degrees(90))
  await fs.writeFile(rotatedPdf, await rotatedDoc.save())
  const rotatedOut = path.join(dir, 'rotated-a4.pdf')
  const rotatedResult = await mergePdfs({
    files: [{ path: rotatedPdf, kind: 'pdf' }],
    outputPath: rotatedOut,
    options: { paper: 'a4', orientation: 'landscape', marginMm: 0 }
  })
  let rotatedSize = ''
  let rotatedAngle = -1
  if (rotatedResult.ok) {
    const doc = await loadSourcePdf(rotatedOut)
    const page = doc.getPage(0)
    const size = page.getSize()
    rotatedSize = `${Math.round(size.width)}x${Math.round(size.height)}`
    rotatedAngle = page.getRotation().angle
  }
  check(
    '旋转页面统一到 A4 时按显示方向缩放',
    rotatedResult.ok && rotatedSize === '842x595' && rotatedAngle === 0,
    rotatedResult.ok ? `${rotatedSize} / 旋转 ${rotatedAngle}°` : rotatedResult.error
  )

  // 2) 损坏文件必须给出明确错误
  const brokenResult = await mergePdfs({
    files: [{ path: broken, kind: 'pdf' }],
    outputPath: path.join(dir, 'broken-out.pdf'),
    options: { paper: 'a4', orientation: 'portrait', marginMm: 10 }
  })
  check(
    '损坏的 PDF 返回可读错误',
    brokenResult.ok === false && /损坏|不是有效的 PDF/.test(brokenResult.error),
    brokenResult.ok ? '未报错（异常）' : brokenResult.error
  )

  // 3) 页面组织：重排 + 旋转 + 复制 + 删除
  const editedPath = path.join(dir, 'edited.pdf')
  const editResult = await applyEdits({
    sourcePath: pdfB,
    outputPath: editedPath,
    pages: [
      { sourceIndex: 2, rotation: 0 },
      { sourceIndex: 0, rotation: 90 },
      { sourceIndex: 1, rotation: 180 },
      { sourceIndex: 0, rotation: 90 }
    ]
  })
  const editedDoc = editResult.ok ? await loadSourcePdf(editedPath) : null
  const rotations = editedDoc?.getPages().map((page) => page.getRotation().angle) ?? []
  check(
    '页面重排/旋转/复制写入真实 PDF',
    editResult.ok && editedDoc?.getPageCount() === 4 &&
      rotations.join(',') === '0,90,180,90' &&
      Math.round(editedDoc.getPage(1).getSize().width) === 300 &&
      Math.round(editedDoc.getPage(1).getSize().height) === 400,
    editResult.ok ? `4 页，旋转 ${rotations.join('/')}` : editResult.error
  )

  // 3b) 数据安全：不允许把编辑结果或合并结果直接覆盖源文件
  const overwriteEdit = await applyEdits({
    sourcePath: pdfB,
    outputPath: pdfB,
    pages: [{ sourceIndex: 0, rotation: 0 }]
  })
  const overwriteMerge = await mergePdfs({
    files: [{ path: pdfA, kind: 'pdf' }],
    outputPath: pdfA,
    options: { paper: 'original', orientation: 'auto', marginMm: 0 }
  })
  check(
    '保存/合并拒绝覆盖源文件',
    overwriteEdit.ok === false && /原文件|覆盖/.test(overwriteEdit.error) &&
      overwriteMerge.ok === false && /源文件|覆盖/.test(overwriteMerge.error),
    `${overwriteEdit.ok ? '编辑未拦截' : overwriteEdit.error}；${overwriteMerge.ok ? '合并未拦截' : overwriteMerge.error}`
  )

  // 4) 拆分
  const splitDir = path.join(dir, 'split')
  await fs.mkdir(splitDir, { recursive: true })
  const splitResult = await splitPdf({
    sourcePath: pdfB,
    outputDir: splitDir,
    baseName: 'b',
    pages: [
      { sourceIndex: 0, rotation: 0 },
      { sourceIndex: 1, rotation: 0 },
      { sourceIndex: 2, rotation: 90 }
    ]
  })
  check(
    '按页拆分生成 3 个单页文件',
    splitResult.ok && splitResult.files.length === 3 &&
      (await loadSourcePdf(splitResult.files[2])).getPageCount() === 1,
    splitResult.ok ? `生成 ${splitResult.files.length} 个文件` : splitResult.error
  )

  // 5) 打印：页面图像 → 打印 HTML → 真实 PDF（验证版面尺寸）
  const pngData = await fs.readFile(png)
  const dataUrl = `data:image/png;base64,${pngData.toString('base64')}`
  const printPagesPayload = [
    { dataUrl, widthPt: 400, heightPt: 300 },
    { dataUrl, widthPt: 400, heightPt: 300 }
  ]
  const validationError = validatePrintPages(printPagesPayload)
  const html = buildPrintHtml(printPagesPayload, '打印自检')
  const printPdfPath = path.join(dir, 'print.pdf')
  let printError = ''
  try {
    await htmlToPdf(html, printPdfPath, { preferCSSPageSize: true })
  } catch (err) {
    printError = err instanceof Error ? err.message : String(err)
  }
  let printSizes: string[] = []
  if (!printError) {
    const printDoc = await loadSourcePdf(printPdfPath)
    printSizes = printDoc.getPages().map((page) => {
      const { width, height } = page.getSize()
      return `${Math.round(width)}x${Math.round(height)}`
    })
    printError = printDoc.getPageCount() === 2 ? '' : `页数不对：${printDoc.getPageCount()}`
  }
  check(
    '打印页面 HTML 按真实尺寸分页',
    validationError === null && !printError && printSizes.join('/') === '400x300/400x300',
    printError || printSizes.join(' / ')
  )

  // 5b) 混合页面尺寸：统一纸张输出，且不产生空白页
  const mixedPath = path.join(dir, 'print-mixed.pdf')
  let mixedDetail = ''
  let mixedOk = false
  try {
    await htmlToPdf(
      buildPrintHtml([
        { dataUrl, widthPt: 595.28, heightPt: 841.89 },
        { dataUrl, widthPt: 400, heightPt: 300 }
      ], '混合尺寸'),
      mixedPath,
      { preferCSSPageSize: true }
    )
    const mixedDoc = await loadSourcePdf(mixedPath)
    mixedOk = mixedDoc.getPageCount() === 2
    mixedDetail = `${mixedDoc.getPageCount()} 页 / ${Math.round(mixedDoc.getPage(0).getSize().width)}x${Math.round(mixedDoc.getPage(0).getSize().height)}`
  } catch (err) {
    mixedDetail = err instanceof Error ? err.message : String(err)
  }
  check('混合尺寸页面不产生空白页', mixedOk, mixedDetail)

  // 6) DOCX 转换（无 LibreOffice 时走内置近似转换）
  const docxMergePath = path.join(dir, 'docx-merged.pdf')
  const docxResult = await mergePdfs({
    files: [{ path: docx, kind: 'office' }],
    outputPath: docxMergePath,
    options: { paper: 'a4', orientation: 'auto', marginMm: 10 }
  })
  const docxDoc = docxResult.ok ? await loadSourcePdf(docxMergePath) : null
  check(
    'DOCX 转换为可打开的 PDF',
    docxResult.ok && (docxDoc?.getPageCount() ?? 0) >= 1,
    docxResult.ok ? `${docxResult.pageCount} 页；${docxResult.warnings.join('；') || '无提示'}` : docxResult.error
  )

  // 7) 打印预览用临时 PDF
  const tempBuild = await buildTempPdf({ sourcePath: pdfA, pages: [{ sourceIndex: 1, rotation: 0 }] })
  check(
    '打印预览临时 PDF 生成',
    tempBuild.ok && (await loadSourcePdf(tempBuild.path)).getPageCount() === 1,
    tempBuild.ok ? '生成 1 页' : tempBuild.error
  )

  // 8) 内置 PPTX：长内容不应固定裁切在一页内（直接调用，避免受本机 LibreOffice 影响）。
  let pptxDetail = ''
  let pptxOk = false
  try {
    const JSZip = require('jszip') as typeof import('jszip')
    const zip = new JSZip()
    const paragraphs = Array.from({ length: 150 }, (_, i) => `<a:p><a:r><a:t>Line ${i + 1} sample content</a:t></a:r></a:p>`).join('')
    zip.file('ppt/slides/slide1.xml', `<p:sld xmlns:p="p" xmlns:a="a">${paragraphs}</p:sld>`)
    const pptxPath = path.join(dir, 'long-slide.pptx')
    const pptxPdf = path.join(dir, 'long-slide.pdf')
    await fs.writeFile(pptxPath, await zip.generateAsync({ type: 'nodebuffer' }))
    await pptxToPdf(pptxPath, pptxPdf)
    const result = await loadSourcePdf(pptxPdf)
    pptxOk = result.getPageCount() > 1
    pptxDetail = `长幻灯片输出 ${result.getPageCount()} 页`
  } catch (err) {
    pptxDetail = err instanceof Error ? err.message : String(err)
  }
  check('内置 PPTX 长内容允许跨页', pptxOk, pptxDetail)

  // 短内容幻灯片不能因为 min-height 与分页规则多出空白页。
  let slidesOk = false
  let slidesDetail = ''
  try {
    const JSZip = require('jszip') as typeof import('jszip')
    const zip = new JSZip()
    for (let i = 1; i <= 3; i++) {
      zip.file(
        `ppt/slides/slide${i}.xml`,
        `<p:sld xmlns:p="p" xmlns:a="a"><a:p><a:r><a:t>第 ${i} 张幻灯片</a:t></a:r></a:p></p:sld>`
      )
    }
    const pptxPath = path.join(dir, 'three-slides.pptx')
    const pptxPdf = path.join(dir, 'three-slides.pdf')
    await fs.writeFile(pptxPath, await zip.generateAsync({ type: 'nodebuffer' }))
    await pptxToPdf(pptxPath, pptxPdf)
    const count = (await loadSourcePdf(pptxPdf)).getPageCount()
    slidesOk = count === 3
    slidesDetail = `3 张幻灯片输出 ${count} 页`
  } catch (err) {
    slidesDetail = err instanceof Error ? err.message : String(err)
  }
  check('多张短幻灯片不产生空白页', slidesOk, slidesDetail)

  // 多工作表工作簿：每个工作表都要出现，不能被静默丢弃。
  let sheetOk = false
  let sheetDetail = ''
  try {
    const XLSX = require('xlsx') as typeof import('xlsx')
    const workbook = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([['名称', '数量'], ['甲', 1]]), '第一表')
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([['备注'], ['第二条']]), '第二表')
    const xlsxPath = path.join(dir, 'two-sheets.xlsx')
    const xlsxPdf = path.join(dir, 'two-sheets.pdf')
    XLSX.writeFile(workbook, xlsxPath)
    await xlsxToPdf(xlsxPath, xlsxPdf)
    const count = (await loadSourcePdf(xlsxPdf)).getPageCount()
    sheetOk = count === 2
    sheetDetail = `2 个工作表输出 ${count} 页`
  } catch (err) {
    sheetDetail = err instanceof Error ? err.message : String(err)
  }
  check('多工作表 Excel 全部转换', sheetOk, sheetDetail)

  // 手机照片：带 EXIF 方向标记的 JPEG 必须按转正后的尺寸出页（否则照片会横躺）
  let exifOk = false
  let exifDetail = ''
  try {
    const jpeg = await makeTestJpeg(240, 120)
    const rawPath = path.join(dir, 'photo-raw.jpg')
    const rotPath = path.join(dir, 'photo-rot6.jpg')
    await fs.writeFile(rawPath, jpeg)
    await fs.writeFile(rotPath, injectJpegOrientation(jpeg, 6))
    const options = { paper: 'original' as const, orientation: 'auto' as const, marginMm: 0 }
    const rawResult = await mergePdfs({
      files: [{ path: rawPath, kind: 'image' }],
      outputPath: path.join(dir, 'photo-raw.pdf'),
      options
    })
    const rotResult = await mergePdfs({
      files: [{ path: rotPath, kind: 'image' }],
      outputPath: path.join(dir, 'photo-rot6.pdf'),
      options
    })
    if (!rawResult.ok) throw new Error(rawResult.error)
    if (!rotResult.ok) throw new Error(rotResult.error)
    const rawSize = (await loadSourcePdf(rawResult.outputPath)).getPage(0).getSize()
    const rotSize = (await loadSourcePdf(rotResult.outputPath)).getPage(0).getSize()
    exifOk =
      Math.round(rawSize.width) === 180 &&
      Math.round(rawSize.height) === 90 &&
      Math.round(rotSize.width) === 90 &&
      Math.round(rotSize.height) === 180
    exifDetail = `无标记 ${Math.round(rawSize.width)}×${Math.round(rawSize.height)}，方向 6 → ${Math.round(rotSize.width)}×${Math.round(rotSize.height)}`
  } catch (err) {
    exifDetail = err instanceof Error ? err.message : String(err)
  }
  check('带 EXIF 方向标记的 JPEG 按转正后的尺寸出页', exifOk, exifDetail)

  // 内置转换的 CSP 必须放行 data: 内嵌图片，否则 DOCX/PPTX 里的图片会全部丢失。
  let inlineImageOk = false
  let inlineImageDetail = ''
  const imgWin = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true } })
  try {
    const png = makeTestPng(64, 48, [37, 99, 235])
    const htmlPath = path.join(dir, 'inline-image.html')
    await fs.writeFile(
      htmlPath,
      wrapHtml(`<p>内嵌图片</p><img src="data:image/png;base64,${png.toString('base64')}" alt="">`),
      'utf8'
    )
    await imgWin.loadFile(htmlPath)
    await waitForAssets(imgWin, 8000)
    const sizes = await imgWin.webContents.executeJavaScript(
      `(() => { const img = document.images[0]; return img ? [img.naturalWidth, img.naturalHeight] : [0, 0] })()`
    )
    inlineImageOk = Array.isArray(sizes) && sizes[0] === 64 && sizes[1] === 48
    inlineImageDetail = `图片解码尺寸 ${Array.isArray(sizes) ? sizes.join('×') : '未知'}`
  } catch (err) {
    inlineImageDetail = err instanceof Error ? err.message : String(err)
  } finally {
    if (!imgWin.isDestroyed()) imgWin.destroy()
  }
  check('内置转换未被 CSP 拦截 data: 内嵌图片', inlineImageOk, inlineImageDetail)

  // 已经失败的图片不会再触发 load/error，不能一直等到超时。
  const assetWin = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true } })
  let assetOk = false
  let assetDetail = ''
  try {
    await assetWin.loadURL('data:text/html,<img src="file:///justskrpdf-nonexistent-image.png">')
    const started = Date.now()
    await waitForAssets(assetWin, 4000)
    const elapsed = Date.now() - started
    assetOk = elapsed < 3000
    assetDetail = `等待 ${elapsed} ms`
  } catch (err) {
    assetDetail = err instanceof Error ? err.message : String(err)
  } finally {
    if (!assetWin.isDestroyed()) assetWin.destroy()
  }
  check('失效图片不会拖到资源等待超时', assetOk, assetDetail)

  // 9) 输出报告
  const passed = results.filter((item) => item.ok).length
  console.log('\n[e2e] 自检结果：')
  for (const item of results) {
    console.log(`  ${item.ok ? '✅' : '❌'} ${item.name} —— ${item.detail}`)
  }
  console.log(`\n[e2e] ${passed}/${results.length} 项通过`)

  const reportPath = path.join(dir, 'report.json')
  await fs.writeFile(reportPath, JSON.stringify({ results, passed, total: results.length }, null, 2), 'utf8')
  console.log(`[e2e] 报告：${reportPath}`)

  return passed === results.length ? 0 : 1
}
