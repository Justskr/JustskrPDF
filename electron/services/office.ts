import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import fs from 'node:fs/promises'
import fssync from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { createTempDir } from './temp'
import { htmlToPdf } from './htmlPdf'
import { getExtension, getStem } from '../../src/shared/fileTypes'

const execFileAsync = promisify(execFile)

let cachedLibreOffice: string | null | undefined

/** 查找 LibreOffice（有则用高保真转换，没有则用内置近似转换） */
export async function findLibreOffice(): Promise<string | null> {
  if (cachedLibreOffice !== undefined) return cachedLibreOffice

  const candidates: string[] = []
  if (process.platform === 'win32') {
    candidates.push(
      'C:\\Program Files\\LibreOffice\\program\\soffice.exe',
      'C:\\Program Files (x86)\\LibreOffice\\program\\soffice.exe'
    )
    if (process.env.LOCALAPPDATA) {
      candidates.push(path.join(process.env.LOCALAPPDATA, 'Programs', 'LibreOffice', 'program', 'soffice.exe'))
    }
    if (process.env.ProgramW6432) {
      candidates.push(path.join(process.env.ProgramW6432, 'LibreOffice', 'program', 'soffice.exe'))
    }
  } else if (process.platform === 'darwin') {
    candidates.push('/Applications/LibreOffice.app/Contents/MacOS/soffice')
  } else {
    candidates.push('/usr/bin/soffice', '/usr/local/bin/soffice', '/snap/bin/libreoffice')
  }

  for (const candidate of candidates) {
    if (fssync.existsSync(candidate)) {
      cachedLibreOffice = candidate
      return candidate
    }
  }

  try {
    const { stdout } = await execFileAsync(process.platform === 'win32' ? 'where' : 'which', ['soffice'], {
      windowsHide: true,
      timeout: 8000
    })
    const found = stdout.split(/\r?\n/).map((line) => line.trim()).find((line) => line && fssync.existsSync(line))
    if (found) {
      cachedLibreOffice = found
      return found
    }
  } catch {
    /* PATH 中没有 soffice */
  }

  cachedLibreOffice = null
  return null
}

export interface OfficeConversion {
  pdfPath: string
  engine: 'libreoffice' | 'builtin'
  warning?: string
}

/**
 * 把 DOCX / XLSX / PPTX 转成 PDF。
 * 优先调用本机 LibreOffice；没有的话退回内置近似转换，并通过 warning 明确告知用户。
 */
export async function convertOfficeToPdf(filePath: string): Promise<OfficeConversion> {
  const ext = getExtension(filePath)
  const libreOffice = await findLibreOffice()
  let libreOfficeFailed = false

  if (libreOffice) {
    const outDir = await createTempDir('lo')
    const profileDir = await createTempDir('loprofile')
    const profileUrl = pathToFileURL(path.join(profileDir, 'profile')).toString()
    try {
      await execFileAsync(
        libreOffice,
        [
          '--headless', '--norestore', '--nolockcheck', '--nodefault', '--nofirststartwizard',
          `-env:UserInstallation=${profileUrl}`,
          '--convert-to', 'pdf',
          '--outdir', outDir,
          filePath
        ],
        { timeout: 180000, windowsHide: true, maxBuffer: 8 * 1024 * 1024 }
      )
      const expected = path.join(outDir, `${getStem(filePath)}.pdf`)
      if (fssync.existsSync(expected)) {
        return { pdfPath: expected, engine: 'libreoffice' }
      }
      const produced = (await fs.readdir(outDir)).find((name) => name.toLowerCase().endsWith('.pdf'))
      if (produced) {
        return { pdfPath: path.join(outDir, produced), engine: 'libreoffice' }
      }
      libreOfficeFailed = true
    } catch {
      libreOfficeFailed = true
    }
  }

  const outDir = await createTempDir('builtin')
  const outPath = path.join(outDir, `${getStem(filePath)}.pdf`)
  if (ext === 'docx') {
    await docxToPdf(filePath, outPath)
  } else if (ext === 'xlsx') {
    await xlsxToPdf(filePath, outPath)
  } else if (ext === 'pptx') {
    await pptxToPdf(filePath, outPath)
  } else {
    throw new Error(`不支持的 Office 格式：.${ext}`)
  }

  const reason = libreOfficeFailed
    ? 'LibreOffice 转换失败，已改用内置近似转换'
    : '未检测到 LibreOffice，已使用内置近似转换（安装 LibreOffice 可改善版式还原）'
  const detail = ext === 'pptx'
    ? '；仅提取部分文字和关联图片，不保留原始布局，内容较多时可能跨页，请核对结果'
    : '；原始格式和版式可能无法保留，请核对结果'
  return { pdfPath: outPath, engine: 'builtin', warning: reason + detail }
}

const FONT_STACK = '"Microsoft YaHei", "PingFang SC", "Segoe UI", sans-serif'
const COLOR_INK = '#111827'
const COLOR_MUTED = '#64748b'
const COLOR_BORDER = '#cbd5e1'
const COLOR_HEADER = '#eef2f7'
const COLOR_ZEBRA = '#f8fafc'

/** 三种内置转换共用的排版基线：同一字体、同一套标题层级与表格样式 */
const BASE_CSS = `
  html, body { margin: 0; padding: 0; }
  body { font-family: ${FONT_STACK}; font-size: 11pt; line-height: 1.65; color: ${COLOR_INK}; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  img { max-width: 100%; height: auto; }
  table { border-collapse: collapse; width: 100%; }
  td, th { border: 1px solid ${COLOR_BORDER}; padding: 4px 6px; vertical-align: top; word-break: break-word; }
  tr:first-child td, thead th { background: ${COLOR_HEADER}; font-weight: 600; }
  tr:nth-child(even) td { background: ${COLOR_ZEBRA}; }
  h1, h2, h3 { color: ${COLOR_INK}; line-height: 1.35; margin: 0 0 8px; }
  h1 { font-size: 20pt; margin-bottom: 12px; }
  h2 { font-size: 15pt; margin: 18px 0 8px; }
  h3 { font-size: 12.5pt; margin: 14px 0 6px; }
  p { margin: 0 0 8px; }
  ul, ol { margin: 0 0 8px 22px; }
`

const DOCX_CSS = `${BASE_CSS}
  @page { size: A4; margin: 16mm 14mm; }
`

const XLSX_CSS = `${BASE_CSS}
  @page { size: A4 landscape; margin: 12mm; }
  body { font-size: 9.5pt; line-height: 1.5; }
  .sheet-block { page-break-after: always; }
  .sheet-block:last-child { page-break-after: auto; }
  .sheet-block h2 { font-size: 12.5pt; margin: 0 0 6px; color: ${COLOR_MUTED}; }
  table { margin-bottom: 10px; table-layout: fixed; }
  td, th { padding: 3px 5px; }
`

const PPTX_CSS = `${BASE_CSS}
  @page { size: 13.333in 7.5in; margin: 0; }
  body { font-size: 14pt; }
  .slide { width: 13.333in; min-height: 7.49in; box-sizing: border-box; padding: 0.55in 0.7in; page-break-after: always; background: #ffffff; }
  .slide:last-child { page-break-after: auto; }
  .slide header { font-size: 10pt; color: ${COLOR_MUTED}; margin-bottom: 10px; }
  .imgs { display: block; margin-bottom: 14px; }
  .imgs img { max-height: 3.6in; max-width: 45%; object-fit: contain; margin: 6px; border: 1px solid ${COLOR_BORDER}; }
  ul { margin: 0; padding-left: 24px; font-size: 16pt; line-height: 1.55; }
  li { margin-bottom: 6px; }
  .empty { color: ${COLOR_MUTED}; font-size: 14pt; }
`

/** 统一的 HTML 外壳：带 CSP，禁止加载外部资源或执行脚本（Office 内容视为不可信）。 */
export function wrapHtml(body: string, css = DOCX_CSS): string {
  // Office 文档内容不可信：允许内嵌图片和样式，不加载网络或本地资源，也不执行脚本。
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; base-uri 'none'"><style>${css}</style></head><body>${body}</body></html>`
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function decodeXmlEntities(text: string): string {
  return text
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&')
}

async function docxToPdf(filePath: string, outPath: string): Promise<void> {
  // mammoth 无官方类型声明，这里用最小接口约束
  const mammoth = require('mammoth') as {
    convertToHtml(input: { path: string }): Promise<{ value: string; messages: unknown[] }>
  }
  const { value } = await mammoth.convertToHtml({ path: filePath })
  if (!value.trim()) {
    throw new Error('文档中没有可转换的内容（可能是空白文档或加密文档）')
  }
  await htmlToPdf(wrapHtml(value), outPath, { preferCSSPageSize: true })
}

type XlsxModule = typeof import('xlsx')

/** 按内容长度估算列宽（百分比），让宽表不再平均分配每一列 */
function columnWidths(sheet: import('xlsx').WorkSheet, XLSX: XlsxModule): number[] | null {
  const ref = sheet['!ref']
  if (!ref) return null
  const range = XLSX.utils.decode_range(ref)
  const count = range.e.c - range.s.c + 1
  if (count < 1 || count > 40) return null

  const declared = (sheet as { '!cols'?: Array<{ wch?: number; wpx?: number }> })['!cols']
  const widths: number[] = []
  let hasDeclared = false
  for (let index = 0; index < count; index++) {
    const column = declared?.[index]
    const width = column?.wch ?? (column?.wpx ? column.wpx / 7 : 0)
    if (width > 0) hasDeclared = true
    widths.push(width > 0 ? Math.min(60, width) : 0)
  }

  if (!hasDeclared) {
    widths.fill(8)
    for (let row = range.s.r; row <= range.e.r; row++) {
      for (let col = range.s.c; col <= range.e.c; col++) {
        const cell = sheet[XLSX.utils.encode_cell({ r: row, c: col })] as
          | { w?: string; v?: unknown }
          | undefined
        const text = cell?.w ?? (cell?.v != null ? String(cell.v) : '')
        const index = col - range.s.c
        widths[index] = Math.max(widths[index], Math.min(40, text.length + 2))
      }
    }
  }

  const total = widths.reduce((sum, width) => sum + width, 0)
  if (!(total > 0)) return null
  return widths.map((width) => Math.max(4, Math.round((width / total) * 100)))
}

/** 取出工作表的第一个 table，并按估算列宽注入 colgroup */
function sheetTable(sheet: import('xlsx').WorkSheet, XLSX: XlsxModule): string {
  const raw = XLSX.utils.sheet_to_html(sheet, {})
  const match = /<table[\s\S]*<\/table>/i.exec(raw)
  if (!match) return '<p>（空工作表）</p>'
  const widths = columnWidths(sheet, XLSX)
  if (!widths) return match[0]
  const colgroup = `<colgroup>${widths.map((width) => `<col style="width:${width}%">`).join('')}</colgroup>`
  return match[0].replace(/<table([^>]*)>/i, `<table$1>${colgroup}`)
}

/** 内置近似转换，单独导出供主进程自检覆盖。 */
export async function xlsxToPdf(filePath: string, outPath: string): Promise<void> {
  const XLSX = require('xlsx') as XlsxModule
  const workbook = XLSX.readFile(filePath, { cellStyles: false })
  const blocks: string[] = []
  for (const sheetName of workbook.SheetNames) {
    const sheet = workbook.Sheets[sheetName]
    if (!sheet) continue
    blocks.push(
      `<section class="sheet-block"><h2>工作表：${escapeHtml(sheetName)}</h2>${sheetTable(sheet, XLSX)}</section>`
    )
  }
  if (blocks.length === 0) throw new Error('工作簿中没有可转换的工作表')
  await htmlToPdf(wrapHtml(blocks.join('\n'), XLSX_CSS), outPath, { preferCSSPageSize: true })
}

/** 内置近似转换，单独导出供主进程自检覆盖。 */
export async function pptxToPdf(filePath: string, outPath: string): Promise<void> {
  const JSZip = require('jszip') as typeof import('jszip')
  const buffer = await fs.readFile(filePath)
  const zip = await JSZip.loadAsync(buffer)

  const slideNames = Object.keys(zip.files)
    .filter((name) => /^ppt\/slides\/slide\d+\.xml$/.test(name))
    .sort((a, b) => {
      const na = Number(/slide(\d+)\.xml$/.exec(a)?.[1] ?? 0)
      const nb = Number(/slide(\d+)\.xml$/.exec(b)?.[1] ?? 0)
      return na - nb
    })

  if (slideNames.length === 0) {
    throw new Error('演示文稿中没有找到幻灯片（文件可能已损坏）')
  }
  const pages: string[] = []
  for (let index = 0; index < slideNames.length; index++) {
    const slidePath = slideNames[index]
    const xml = await zip.file(slidePath)?.async('string')
    if (!xml) continue

    const paragraphs = xml.split('</a:p>').map((chunk) => {
      const texts = [...chunk.matchAll(/<a:t>([\s\S]*?)<\/a:t>/g)].map((m) => decodeXmlEntities(m[1]))
      return texts.join('').trim()
    }).filter(Boolean)

    const relsPath = slidePath.replace('ppt/slides/', 'ppt/slides/_rels/') + '.rels'
    const relsXml = await zip.file(relsPath)?.async('string')
    const images: string[] = []
    if (relsXml) {
      const targets = [...relsXml.matchAll(/Target="([^"]+\.(?:png|jpe?g))"/gi)]
        .map((m) => m[1])
      for (const target of targets) {
        const resolved = path.posix.normalize(path.posix.join('ppt/slides', target))
        const file = zip.file(resolved)
        if (!file) continue
        const base64 = await file.async('base64')
        const mime = /\.png$/i.test(resolved) ? 'image/png' : 'image/jpeg'
        images.push(`data:${mime};base64,${base64}`)
      }
    }

    const imageHtml = images.length
      ? `<div class="imgs">${images.map((src) => `<img src="${src}" alt="">`).join('')}</div>`
      : ''
    const textHtml = paragraphs.length
      ? `<ul>${paragraphs.map((t) => `<li>${escapeHtml(t)}</li>`).join('')}</ul>`
      : '<p class="empty">（此页没有可提取的文字）</p>'

    pages.push(`<section class="slide"><header>第 ${index + 1} 页 / 共 ${slideNames.length} 页</header>${imageHtml}${textHtml}</section>`)
  }

  if (pages.length === 0) {
    throw new Error('演示文稿中没有可提取的幻灯片内容（文件可能已损坏）')
  }

  await htmlToPdf(wrapHtml(pages.join('\n'), PPTX_CSS), outPath, { preferCSSPageSize: true })
}
