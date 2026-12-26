/**
 * 极简 EXIF 方向（Orientation, tag 0x0112）读取。
 *
 * 手机拍照常把照片存成“横向像素 + 方向标记”，看图软件会自动转正。
 * 转 PDF 时如果不认这个标记，照片就会横躺——这里只解析方向这一个字段，
 * 不做其它 EXIF 处理，也不依赖第三方库。
 *
 * 返回值遵循 EXIF 规范：1 = 正常，3 = 旋转 180°，6 = 顺时针 90°，8 = 逆时针 90°。
 * 镜像类（2/4/5/7）以及解析失败统一返回 1，按正常方向处理。
 */

function isLittleEndian(bytes: Uint8Array, start: number): boolean {
  return bytes[start] === 0x49 && bytes[start + 1] === 0x49
}

function readAscii(bytes: Uint8Array, start: number, length: number): string {
  let text = ''
  for (let i = 0; i < length; i += 1) text += String.fromCharCode(bytes[start + i])
  return text
}

function readTiffOrientation(bytes: Uint8Array, start: number): number | null {
  if (start + 8 > bytes.length) return null
  const little = isLittleEndian(bytes, start)
  const big = bytes[start] === 0x4d && bytes[start + 1] === 0x4d
  if (!little && !big) return null

  const u16 = (offset: number): number =>
    little ? bytes[offset] | (bytes[offset + 1] << 8) : (bytes[offset] << 8) | bytes[offset + 1]
  const u32 = (offset: number): number =>
    little
      ? ((bytes[offset] | (bytes[offset + 1] << 8) | (bytes[offset + 2] << 16) | (bytes[offset + 3] << 24)) >>> 0)
      : (((bytes[offset] << 24) | (bytes[offset + 1] << 16) | (bytes[offset + 2] << 8) | bytes[offset + 3]) >>> 0)

  if (u16(start + 2) !== 42) return null
  const ifdOffset = u32(start + 4)
  const ifd = start + ifdOffset
  if (ifdOffset === 0 || ifd + 2 > bytes.length) return null

  const count = u16(ifd)
  for (let i = 0; i < count; i += 1) {
    const entry = ifd + 2 + i * 12
    if (entry + 12 > bytes.length) return null
    if (u16(entry) !== 0x0112) continue
    const value = u16(entry + 8)
    return value >= 1 && value <= 8 ? value : null
  }
  return null
}

/** 读取 JPEG 的 EXIF 方向；非 JPEG、无 EXIF 或解析失败时返回 1 */
export function readJpegOrientation(bytes: Uint8Array): number {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return 1

  let offset = 2
  while (offset + 4 <= bytes.length) {
    if (bytes[offset] !== 0xff) {
      offset += 1
      continue
    }
    const marker = bytes[offset + 1]
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      offset += 2
      continue
    }
    // 0xDA（扫描数据开始）之后是压缩数据，不再有元数据段
    if (marker === 0xda || marker === 0xd9) break

    const length = (bytes[offset + 2] << 8) | bytes[offset + 3]
    if (length < 2 || offset + 2 + length > bytes.length) break

    if (marker === 0xe1 && length >= 8) {
      const start = offset + 4
      if (readAscii(bytes, start, 4) === 'Exif' && bytes[start + 4] === 0 && bytes[start + 5] === 0) {
        const orientation = readTiffOrientation(bytes, start + 6)
        if (orientation) return orientation
      }
    }
    offset += 2 + length
  }
  return 1
}

/** 该方向是否需要把长宽对调后再排版 */
export function orientationSwapsAxes(orientation: number): boolean {
  return orientation === 6 || orientation === 8
}
