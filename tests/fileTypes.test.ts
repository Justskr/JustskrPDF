import { describe, expect, it } from 'vitest'
import {
  detectKind,
  getExtension,
  getStem,
  isPdfHeader,
  isSupportedFile,
  sniffImageType,
  SUPPORTED_EXTENSIONS,
  unsupportedReason
} from '../src/shared/fileTypes'

describe('文件类型识别', () => {
  it('识别支持的类型', () => {
    expect(detectKind('C:\\docs\\报告.PDF')).toBe('pdf')
    expect(detectKind('/tmp/a.jpeg')).toBe('image')
    expect(detectKind('photo.PNG')).toBe('image')
    expect(detectKind('合同.docx')).toBe('office')
    expect(detectKind('预算.xlsx')).toBe('office')
    expect(detectKind('汇报.pptx')).toBe('office')
  })

  it('不支持的格式返回 null 并给出可执行建议', () => {
    expect(detectKind('旧文档.doc')).toBeNull()
    expect(detectKind('表格.xls')).toBeNull()
    expect(detectKind('图片.gif')).toBeNull()
    expect(detectKind('没有扩展名')).toBeNull()
    expect(detectKind('.gitignore')).toBeNull()

    expect(unsupportedReason('旧文档.doc')).toContain('另存为 .docx')
    expect(unsupportedReason('图片.webp')).toContain('PNG')
    expect(unsupportedReason('没有扩展名')).toContain('没有扩展名')
    expect(unsupportedReason('a.xyz')).toContain('当前支持')
  })

  it('扩展名与文件名处理', () => {
    expect(getExtension('C:\\a.b\\c.tar.pdf')).toBe('pdf')
    expect(getExtension('noext')).toBe('')
    expect(getStem('C:\\a\\季度 报告.v2.pdf')).toBe('季度 报告.v2')
    expect(getStem('C:\\a\\README')).toBe('README')
    expect(isSupportedFile('x.PPTX')).toBe(true)
    expect(isSupportedFile('x.rar')).toBe(false)
    expect(SUPPORTED_EXTENSIONS).toEqual(expect.arrayContaining(['pdf', 'png', 'jpg', 'jpeg', 'docx', 'xlsx', 'pptx']))
  })
})

describe('文件头校验', () => {
  it('识别 PNG / JPEG', () => {
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0])
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0])
    expect(sniffImageType(png)).toBe('png')
    expect(sniffImageType(jpeg)).toBe('jpeg')
    expect(sniffImageType(new Uint8Array([1, 2, 3, 4]))).toBeNull()
    expect(sniffImageType(new TextEncoder().encode('GIF89a'))).toBeNull()
  })

  it('识别 PDF 头，并允许前面有少量垃圾字节', () => {
    const plain = new TextEncoder().encode('%PDF-1.7\n')
    const messy = new TextEncoder().encode('junk'.repeat(10) + '%PDF-1.4')
    const text = new TextEncoder().encode('this is not a pdf')
    expect(isPdfHeader(plain)).toBe(true)
    expect(isPdfHeader(messy)).toBe(true)
    expect(isPdfHeader(text)).toBe(false)
    expect(isPdfHeader(new Uint8Array([0x25, 0x50]))).toBe(false)
  })
})
