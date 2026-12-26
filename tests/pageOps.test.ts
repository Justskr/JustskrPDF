import { describe, expect, it } from 'vitest'
import {
  duplicateItem,
  moveItem,
  moveItemToGap,
  normalizeRotation,
  pickPages,
  removeItem,
  removeItems,
  rotateItem,
  rotateItems,
  type PageItemBase
} from '../src/shared/pageOps'

const list = (): PageItemBase[] => [
  { sourceIndex: 0, rotation: 0 },
  { sourceIndex: 1, rotation: 0 },
  { sourceIndex: 2, rotation: 0 },
  { sourceIndex: 3, rotation: 0 }
]

const indexes = (items: PageItemBase[]) => items.map((item) => item.sourceIndex)

describe('页面重排', () => {
  it('向后移动', () => {
    expect(indexes(moveItem(list(), 0, 2))).toEqual([1, 2, 0, 3])
  })

  it('向前移动', () => {
    expect(indexes(moveItem(list(), 3, 1))).toEqual([0, 3, 1, 2])
  })

  it('越界会被夹到合法范围，非法下标不改动列表', () => {
    expect(indexes(moveItem(list(), 0, 99))).toEqual([1, 2, 3, 0])
    expect(indexes(moveItem(list(), 9, 0))).toEqual([0, 1, 2, 3])
    expect(indexes(moveItem(list(), 1, 1))).toEqual([0, 1, 2, 3])
  })

  it('拖放到间隙（Drop indicator）语义正确', () => {
    // 把第 0 个拖到第 2 个之前 => 结果为 [1,0,2,3]
    expect(indexes(moveItemToGap(list(), 0, 2))).toEqual([1, 0, 2, 3])
    // 把第 3 个拖到第 0 个之前
    expect(indexes(moveItemToGap(list(), 3, 0))).toEqual([3, 0, 1, 2])
    // 拖到末尾
    expect(indexes(moveItemToGap(list(), 0, 4))).toEqual([1, 2, 3, 0])
  })

  it('不会修改原数组', () => {
    const original = list()
    moveItem(original, 0, 3)
    expect(indexes(original)).toEqual([0, 1, 2, 3])
  })
})

describe('页面删除 / 旋转 / 复制', () => {
  it('删除指定页', () => {
    expect(indexes(removeItem(list(), 1))).toEqual([0, 2, 3])
    expect(indexes(removeItem(list(), 99))).toEqual([0, 1, 2, 3])
  })

  it('旋转叠加并按 360 归一', () => {
    let pages = list()
    pages = rotateItem(pages, 1, 90)
    expect(pages[1].rotation).toBe(90)
    pages = rotateItem(pages, 1, 90)
    expect(pages[1].rotation).toBe(180)
    pages = rotateItem(pages, 1, 180)
    expect(pages[1].rotation).toBe(0)
    expect(normalizeRotation(-90)).toBe(270)
    expect(normalizeRotation(450)).toBe(90)
    expect(normalizeRotation(725)).toBe(0)
  })

  it('复制页插在原页之后，并保留旋转', () => {
    const rotated = rotateItem(list(), 2, 90)
    const copy = duplicateItem(rotated, 2)
    expect(copy).toHaveLength(5)
    expect(copy[2].sourceIndex).toBe(2)
    expect(copy[3]).toMatchObject({ sourceIndex: 2, rotation: 90 })
    expect(copy[3]).not.toBe(copy[2])
  })

  it('按 1 起页码挑选页面', () => {
    expect(indexes(pickPages(list(), [1, 3]))).toEqual([0, 2])
    expect(pickPages(list(), [])).toEqual([])
    expect(indexes(pickPages(list(), [9]))).toEqual([])
  })

  it('批量旋转只影响选中的页面', () => {
    const rotated = rotateItems(list(), [0, 2], 90)
    expect(rotated.map((item) => item.rotation)).toEqual([90, 0, 90, 0])
    expect(indexes(rotated)).toEqual([0, 1, 2, 3])
    // 越界下标忽略，不抛错
    expect(rotateItems(list(), [99], 90).map((item) => item.rotation)).toEqual([0, 0, 0, 0])
  })

  it('批量删除按原始下标处理，不受删除顺序影响', () => {
    expect(indexes(removeItems(list(), [1, 3]))).toEqual([0, 2])
    expect(indexes(removeItems(list(), [0, 1, 2, 3]))).toEqual([])
    expect(indexes(removeItems(list(), [99]))).toEqual([0, 1, 2, 3])
  })
})
