/**
 * 文件类型识别（主进程与渲染进程共用）。
 * 这里只做“扩展名 → 能力类别”的映射，真正的文件内容校验在读取时进行。
 */

export type InputKind = 'pdf' | 'image' | 'office'

export const PDF_EXTENSIONS = ['pdf'] as const
export const IMAGE_EXTENSIONS = ['png', 'jpg', 'jpeg'] as const
export const OFFICE_EXTENSIONS = ['docx', 'xlsx', 'pptx'] as const

export const SUPPORTED_EXTENSIONS: string[] = [
  ...PDF_EXTENSIONS,
  ...IMAGE_EXTENSIONS,
  ...OFFICE_EXTENSIONS
]

const KIND_BY_EXT: Record<string, InputKind> = {
  pdf: 'pdf',
  png: 'image',
  jpg: 'image',
  jpeg: 'image',
  docx: 'office',
  xlsx: 'office',
  pptx: 'office'
}

export const KIND_LABEL: Record<InputKind, string> = {
  pdf: 'PDF',
  image: '图片',
  office: 'Office 文档'
}

/** 明确不支持、并给出可执行建议的扩展名 */
const UNSUPPORTED_HINTS: Record<string, string> = {
  doc: '旧版 Word 格式（.doc）。请用 Word 或 WPS 另存为 .docx 后重试',
  xls: '旧版 Excel 格式（.xls）。请另存为 .xlsx 后重试',
  ppt: '旧版 PowerPoint 格式（.ppt）。请另存为 .pptx 后重试',
  pptm: '启用宏的演示文稿（.pptm）。请另存为 .pptx 后重试',
  docm: '启用宏的文档（.docm）。请另存为 .docx 后重试',
  xlsm: '启用宏的工作簿（.xlsm）。请另存为 .xlsx 后重试',
  gif: 'GIF 动图暂不支持，请转换为 PNG 或 JPG',
  webp: 'WebP 图片暂不支持，请转换为 PNG 或 JPG',
  bmp: 'BMP 图片暂不支持，请转换为 PNG 或 JPG',
  tif: 'TIFF 图片暂不支持，请转换为 PNG 或 JPG',
  tiff: 'TIFF 图片暂不支持，请转换为 PNG 或 JPG',
  heic: 'HEIC 图片暂不支持，请转换为 JPG',
  txt: '纯文本文件暂不支持直接转换',
  md: 'Markdown 文件暂不支持直接转换',
  rtf: 'RTF 文件暂不支持，请另存为 .docx',
  odt: 'ODT 文件暂不支持，请另存为 .docx',
  ods: 'ODS 文件暂不支持，请另存为 .xlsx',
  odp: 'ODP 文件暂不支持，请另存为 .pptx',
  epub: 'EPUB 电子书暂不支持',
  pages: 'Pages 文档暂不支持，请导出为 PDF 或 .docx',
  exe: '可执行文件不能转换为 PDF'
}

/** 取小写扩展名（不含点）。无扩展名时返回空串。 */
export function getExtension(filePath: string): string {
  const name = getBaseName(filePath)
  const dot = name.lastIndexOf('.')
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : ''
}

export function getBaseName(filePath: string): string {
  const parts = String(filePath).split(/[\\/]/)
  return parts[parts.length - 1] ?? ''
}

export function getStem(filePath: string): string {
  const name = getBaseName(filePath)
  const dot = name.lastIndexOf('.')
  return dot > 0 ? name.slice(0, dot) : name
}

export function detectKind(filePath: string): InputKind | null {
  return KIND_BY_EXT[getExtension(filePath)] ?? null
}

export function isSupportedFile(filePath: string): boolean {
  return detectKind(filePath) !== null
}

/** 给用户看的“为什么不能加进来”的说明 */
export function unsupportedReason(filePath: string): string {
  const ext = getExtension(filePath)
  if (!ext) return '无法识别文件类型（没有扩展名）'
  const hint = UNSUPPORTED_HINTS[ext]
  return hint ? `不支持 .${ext} 文件：${hint}` : `不支持 .${ext} 格式，当前支持 PDF、PNG、JPG、DOCX、XLSX、PPTX`
}

/** 通过文件头（magic number）校验图片真实格式，避免“改了后缀的假图片” */
export function sniffImageType(bytes: Uint8Array): 'png' | 'jpeg' | null {
  if (bytes.length >= 8 &&
      bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 &&
      bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a) {
    return 'png'
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'jpeg'
  }
  return null
}

export function isPdfHeader(bytes: Uint8Array): boolean {
  if (bytes.length < 5) return false
  // %PDF- 可能出现在文件开头；个别文件前面有垃圾字节，允许在前 1KB 内查找
  const limit = Math.min(bytes.length - 4, 1024)
  for (let i = 0; i < limit; i++) {
    if (bytes[i] === 0x25 && bytes[i + 1] === 0x50 && bytes[i + 2] === 0x44 && bytes[i + 3] === 0x46 && bytes[i + 4] === 0x2d) {
      return true
    }
  }
  return false
}

export const FILE_DIALOG_FILTERS = [
  { name: '支持的文件（PDF / 图片 / Office）', extensions: SUPPORTED_EXTENSIONS },
  { name: 'PDF 文件', extensions: ['pdf'] },
  { name: '图片（PNG / JPG）', extensions: ['png', 'jpg', 'jpeg'] },
  { name: 'Office 文档（DOCX / XLSX / PPTX）', extensions: ['docx', 'xlsx', 'pptx'] }
]
