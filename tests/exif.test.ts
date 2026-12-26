import { describe, expect, it } from 'vitest'
import { orientationSwapsAxes, readJpegOrientation } from '../src/shared/exif'

/** 造一段最小可解析的 APP1/EXIF（只含方向字段），拼成 JPEG 字节流 */
function jpegWithOrientation(orientation: number, littleEndian = true): Uint8Array {
  const tiff = new Uint8Array(8 + 2 + 12 + 4)
  const u16 = (offset: number, value: number) => {
    if (littleEndian) {
      tiff[offset] = value & 0xff
      tiff[offset + 1] = (value >> 8) & 0xff
    } else {
      tiff[offset] = (value >> 8) & 0xff
      tiff[offset + 1] = value & 0xff
    }
  }
  const u32 = (offset: number, value: number) => {
    if (littleEndian) {
      tiff[offset] = value & 0xff
      tiff[offset + 1] = (value >> 8) & 0xff
      tiff[offset + 2] = (value >> 16) & 0xff
      tiff[offset + 3] = (value >> 24) & 0xff
    } else {
      tiff[offset] = (value >> 24) & 0xff
      tiff[offset + 1] = (value >> 16) & 0xff
      tiff[offset + 2] = (value >> 8) & 0xff
      tiff[offset + 3] = value & 0xff
    }
  }

  tiff[0] = littleEndian ? 0x49 : 0x4d
  tiff[1] = littleEndian ? 0x49 : 0x4d
  u16(2, 42)
  u32(4, 8) // IFD0 从 TIFF 头后 8 字节处开始
  u16(8, 1) // 只有 1 个条目
  u16(10, 0x0112) // Orientation
  u16(12, 3) // SHORT
  u32(14, 1) // count
  u16(18, orientation) // value
  u32(22, 0) // 没有下一个 IFD

  const payload = new Uint8Array(6 + tiff.length)
  payload.set([0x45, 0x78, 0x69, 0x66, 0x00, 0x00], 0) // "Exif\0\0"
  payload.set(tiff, 6)

  const app1Length = payload.length + 2
  const out = new Uint8Array(4 + payload.length + 2)
  out[0] = 0xff
  out[1] = 0xd8
  out[2] = 0xff
  out[3] = 0xe1
  out[4] = (app1Length >> 8) & 0xff
  out[5] = app1Length & 0xff
  out.set(payload, 6)
  out[out.length - 2] = 0xff
  out[out.length - 1] = 0xd9
  return out
}

describe('EXIF 方向识别', () => {
  it('读取各种方向值（两种字节序）', () => {
    for (const orientation of [1, 3, 6, 8]) {
      expect(readJpegOrientation(jpegWithOrientation(orientation))).toBe(orientation)
      expect(readJpegOrientation(jpegWithOrientation(orientation, false))).toBe(orientation)
    }
  })

  it('非 JPEG 或没有 EXIF 时按正常方向处理', () => {
    expect(readJpegOrientation(new Uint8Array([0x89, 0x50, 0x4e, 0x47]))).toBe(1)
    expect(readJpegOrientation(new Uint8Array([0xff, 0xd8, 0xff, 0xd9]))).toBe(1)
    expect(readJpegOrientation(new Uint8Array([]))).toBe(1)
  })

  it('遇到损坏/截断的段不抛异常', () => {
    const truncated = jpegWithOrientation(6).slice(0, 12)
    expect(() => readJpegOrientation(truncated)).not.toThrow()
    expect(readJpegOrientation(truncated)).toBe(1)
  })

  it('跳过非 EXIF 的 APP1 段后仍能读到方向', () => {
    const exif = jpegWithOrientation(6)
    // 在 SOI 之后插入一个 XMP 风格的 APP1（内容不是 Exif\0\0）
    const fakePayload = new Uint8Array(10)
    fakePayload.set([0x68, 0x74, 0x74, 0x70, 0x3a, 0x2f, 0x2f, 0x00, 0x00, 0x00], 0)
    const fakeLength = fakePayload.length + 2
    const merged = new Uint8Array(exif.length + 4 + fakePayload.length)
    merged.set(exif.slice(0, 2), 0)
    merged[2] = 0xff
    merged[3] = 0xe1
    merged[4] = (fakeLength >> 8) & 0xff
    merged[5] = fakeLength & 0xff
    merged.set(fakePayload, 6)
    merged.set(exif.slice(2), 6 + fakePayload.length)
    expect(readJpegOrientation(merged)).toBe(6)
  })

  it('只有 90 度旋转需要对调长宽', () => {
    expect(orientationSwapsAxes(6)).toBe(true)
    expect(orientationSwapsAxes(8)).toBe(true)
    expect(orientationSwapsAxes(1)).toBe(false)
    expect(orientationSwapsAxes(3)).toBe(false)
  })
})
