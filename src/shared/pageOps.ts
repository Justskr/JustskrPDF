/**
 * 页面组织的纯函数逻辑（渲染进程使用，测试直接覆盖）。
 * PageItem 描述“输出 PDF 的第 n 页来自原文档的第 sourceIndex 页，并额外旋转 rotation 度”。
 */

export interface PageItemBase {
  sourceIndex: number
  rotation: number
}

export function normalizeRotation(deg: number): number {
  const normalized = Math.round(deg / 90) * 90
  return ((normalized % 360) + 360) % 360
}

/** 把 from 位置的元素移动到 to 位置（to 为移动后的目标下标） */
export function moveItem<T>(list: readonly T[], from: number, to: number): T[] {
  const next = [...list]
  if (from < 0 || from >= next.length) return next
  const target = Math.max(0, Math.min(next.length - 1, to))
  if (from === target) return next
  const [item] = next.splice(from, 1)
  next.splice(target, 0, item)
  return next
}

/**
 * 拖放插入：把 from 位置的元素插到“目标位置之前的间隙”。
 * beforeIndex 取值 0..list.length（表示插到第 beforeIndex 个元素之前）。
 */
export function moveItemToGap<T>(list: readonly T[], from: number, beforeIndex: number): T[] {
  if (from < 0 || from >= list.length) return [...list]
  const next = [...list]
  const [item] = next.splice(from, 1)
  const insertAt = beforeIndex > from ? beforeIndex - 1 : beforeIndex
  next.splice(Math.max(0, Math.min(next.length, insertAt)), 0, item)
  return next
}

export function removeItem<T>(list: readonly T[], index: number): T[] {
  if (index < 0 || index >= list.length) return [...list]
  return list.filter((_, i) => i !== index)
}

export function rotateItem<T extends PageItemBase>(list: readonly T[], index: number, delta = 90): T[] {
  return list.map((item, i) =>
    i === index ? { ...item, rotation: normalizeRotation(item.rotation + delta) } : item
  )
}

export function rotateAll<T extends PageItemBase>(list: readonly T[], delta = 90): T[] {
  return list.map((item) => ({ ...item, rotation: normalizeRotation(item.rotation + delta) }))
}

/** 同时旋转多个页面（按下标，越界下标自动忽略） */
export function rotateItems<T extends PageItemBase>(
  list: readonly T[],
  indices: readonly number[],
  delta = 90
): T[] {
  const wanted = new Set(indices)
  return list.map((item, index) =>
    wanted.has(index) ? { ...item, rotation: normalizeRotation(item.rotation + delta) } : item
  )
}

/** 同时删除多个页面（按下标，越界下标自动忽略） */
export function removeItems<T>(list: readonly T[], indices: readonly number[]): T[] {
  const wanted = new Set(indices)
  return list.filter((_, index) => !wanted.has(index))
}

export function duplicateItem<T>(list: readonly T[], index: number): T[] {
  if (index < 0 || index >= list.length) return [...list]
  const next = [...list]
  next.splice(index + 1, 0, { ...next[index] })
  return next
}

/** 按页码列表（1 起）挑出页面，保持原有顺序 */
export function pickPages<T>(list: readonly T[], pageNumbers: readonly number[]): T[] {
  const wanted = new Set(pageNumbers.map((n) => n - 1))
  return list.filter((_, index) => wanted.has(index))
}

export function rotationLabel(deg: number): string {
  return `${normalizeRotation(deg)}°`
}
