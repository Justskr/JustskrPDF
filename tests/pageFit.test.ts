import { describe, expect, it } from 'vitest'
import {
  A4,
  displayedSize,
  fitRect,
  marginPtFromMm,
  orientedDraw,
  resolvePaperSize,
  type DrawPlacement,
  type Rect
} from '../src/shared/pageFit'

const landscapeA4 = { width: A4.height, height: A4.width }

/** 用与 pdf-lib 相同的“平移 → 逆时针旋转 → 缩放”语义，算出绘制后的包围盒 */
function bounds(placement: DrawPlacement): Rect {
  const radians = (placement.rotate * Math.PI) / 180
  const cos = Math.cos(radians)
  const sin = Math.sin(radians)
  const corners = [
    [0, 0],
    [placement.width, 0],
    [placement.width, placement.height],
    [0, placement.height]
  ]
  const xs = corners.map(([u, v]) => placement.x + u * cos - v * sin)
  const ys = corners.map(([u, v]) => placement.y + u * sin + v * cos)
  return {
    x: Math.min(...xs),
    y: Math.min(...ys),
    width: Math.max(...xs) - Math.min(...xs),
    height: Math.max(...ys) - Math.min(...ys)
  }
}

describe('显示尺寸与纸张方向', () => {
  it('90°/270° 旋转后长宽互换', () => {
    expect(displayedSize({ width: 300, height: 400 }, 0)).toEqual({ width: 300, height: 400 })
    expect(displayedSize({ width: 300, height: 400 }, 90)).toEqual({ width: 400, height: 300 })
    expect(displayedSize({ width: 300, height: 400 }, 180)).toEqual({ width: 300, height: 400 })
    expect(displayedSize({ width: 300, height: 400 }, 270)).toEqual({ width: 400, height: 300 })
    expect(displayedSize({ width: 300, height: 400 }, -90)).toEqual({ width: 400, height: 300 })
  })

  it('auto 跟随第一页方向，其余按指定方向', () => {
    expect(resolvePaperSize('portrait')).toEqual(A4)
    expect(resolvePaperSize('landscape')).toEqual(landscapeA4)
    expect(resolvePaperSize('auto')).toEqual(A4)
    expect(resolvePaperSize('auto', { width: 400, height: 300 })).toEqual(landscapeA4)
    expect(resolvePaperSize('auto', { width: 300, height: 400 })).toEqual(A4)
  })
})

describe('缩放与居中', () => {
  it('等比装进 A4 并居中', () => {
    const rect = fitRect({ width: 842, height: 595 }, A4, 0)
    expect(rect.width).toBeCloseTo(A4.width, 5)
    expect(rect.height).toBeCloseTo(420.63, 1)
    expect(rect.x).toBeCloseTo(0, 5)
    expect(rect.y).toBeCloseTo((A4.height - rect.height) / 2, 5)
    expect(rect.scale).toBeLessThan(1)
  })

  it('页边距留白且不产生负的可绘制区域', () => {
    expect(marginPtFromMm(10, A4)).toBeCloseTo(28.35, 2)
    // 边距上限为短边的 1/4
    expect(marginPtFromMm(500, A4)).toBeCloseTo(A4.width / 4, 5)
    const rect = fitRect({ width: 400, height: 600 }, A4, 10)
    expect(rect.x).toBeGreaterThanOrEqual(28)
    expect(rect.x + rect.width).toBeLessThanOrEqual(A4.width - 28 + 0.01)
    expect(rect.y + rect.height).toBeLessThanOrEqual(A4.height - 28 + 0.01)
  })
})

describe('旋转内容的绘制定位', () => {
  it('每个旋转角度绘制后都正好覆盖目标矩形', () => {
    const rect: Rect = { x: 10, y: 20, width: 100, height: 50 }
    for (const rotation of [0, 90, 180, 270, 450]) {
      const result = bounds(orientedDraw(rect, rotation))
      expect(result.width).toBeCloseTo(rect.width, 6)
      expect(result.height).toBeCloseTo(rect.height, 6)
      expect(result.x).toBeCloseTo(rect.x, 6)
      expect(result.y).toBeCloseTo(rect.y, 6)
    }
  })

  it('90° 顺时针与 270° 逆时针的锚点方向不同', () => {
    const rect: Rect = { x: 0, y: 0, width: 100, height: 50 }
    expect(orientedDraw(rect, 90)).toEqual({ x: 0, y: 50, width: 50, height: 100, rotate: -90 })
    expect(orientedDraw(rect, 270)).toEqual({ x: 100, y: 0, width: 50, height: 100, rotate: 90 })
  })
})
