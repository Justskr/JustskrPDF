/**
 * 统一纸张时的几何计算（主进程与测试共用，纯函数）。
 * 所有长度单位均为 PDF 点（1 pt = 1/72 英寸）。
 */
import { normalizeRotation } from './pageOps'

export interface Size {
  width: number
  height: number
}

export interface Rect {
  x: number
  y: number
  width: number
  height: number
}

export interface DrawPlacement extends Rect {
  /** 逆时针旋转角度（pdf-lib 的 rotate 语义） */
  rotate: number
}

/** A4 纸张尺寸（pt），与 pdf-lib 的 PageSizes.A4 保持一致 */
export const A4: Size = { width: 595.28, height: 841.89 }

const MM_PER_PT = 25.4 / 72

/** 页面旋转后的显示尺寸（90°/270° 时长宽互换） */
export function displayedSize(size: Size, rotation: number): Size {
  const deg = normalizeRotation(rotation)
  return deg % 180 === 0
    ? { width: size.width, height: size.height }
    : { width: size.height, height: size.width }
}

/** 毫米转 pt，并限制在纸张短边的 1/4 以内，避免边距吃掉整张纸 */
export function marginPtFromMm(marginMm: number, paper: Size): number {
  const mm = Number.isFinite(marginMm) ? Math.max(0, marginMm) : 0
  const raw = mm / MM_PER_PT
  return Math.min(raw, Math.min(paper.width, paper.height) / 4)
}

/** 等比缩放并居中：返回内容在纸张内的绘制矩形与缩放比例 */
export function fitRect(content: Size, paper: Size, marginMm: number): Rect & { scale: number } {
  const margin = marginPtFromMm(marginMm, paper)
  const availableW = Math.max(1, paper.width - margin * 2)
  const availableH = Math.max(1, paper.height - margin * 2)
  const contentW = Math.max(1, content.width)
  const contentH = Math.max(1, content.height)
  const scale = Math.min(availableW / contentW, availableH / contentH)
  const width = contentW * scale
  const height = contentH * scale
  return {
    x: (paper.width - width) / 2,
    y: (paper.height - height) / 2,
    width,
    height,
    scale
  }
}

/**
 * 把“需要旋转显示”的内容画进目标矩形的定位参数。
 * rotation 采用 PDF 页面 /Rotate 语义：90 = 顺时针 90°，270 = 逆时针 90°。
 * pdf-lib 的 rotate 绕锚点逆时针旋转，所以锚点要推回矩形的对应角落。
 */
export function orientedDraw(rect: Rect, rotation: number): DrawPlacement {
  const deg = normalizeRotation(rotation)
  if (deg === 90) {
    return { x: rect.x, y: rect.y + rect.height, width: rect.height, height: rect.width, rotate: -90 }
  }
  if (deg === 180) {
    return { x: rect.x + rect.width, y: rect.y + rect.height, width: rect.width, height: rect.height, rotate: 180 }
  }
  if (deg === 270) {
    return { x: rect.x + rect.width, y: rect.y, width: rect.height, height: rect.width, rotate: 90 }
  }
  return { x: rect.x, y: rect.y, width: rect.width, height: rect.height, rotate: 0 }
}

export type PaperOrientation = 'auto' | 'portrait' | 'landscape'

/**
 * 解析统一 A4 的方向。
 * auto 表示跟随第一页的显示方向：第一页是横的就整本横向，否则纵向。
 */
export function resolvePaperSize(orientation: PaperOrientation, firstPage?: Size): Size {
  const landscape = orientation === 'landscape' ||
    (orientation === 'auto' && Boolean(firstPage) && firstPage!.width > firstPage!.height)
  return landscape
    ? { width: A4.height, height: A4.width }
    : { width: A4.width, height: A4.height }
}
