import { describe, expect, it } from 'vitest'
import { formatPageList, parsePageRanges } from '../src/shared/pageRange'

function pages(input: string, total = 10): number[] {
  const result = parsePageRanges(input, total)
  if (!result.ok) throw new Error(`预期解析成功，实际报错：${result.error}`)
  return result.pages
}

function errorOf(input: string, total = 10): string {
  const result = parsePageRanges(input, total)
  if (result.ok) throw new Error(`预期解析失败，实际得到 ${result.pages.join(',')}`)
  return result.error
}

describe('页码范围解析', () => {
  it('解析单页、区间与组合', () => {
    expect(pages('3')).toEqual([3])
    expect(pages('1-3')).toEqual([1, 2, 3])
    expect(pages('1-3,5')).toEqual([1, 2, 3, 5])
    expect(pages('1-3 5')).toEqual([1, 2, 3, 5])
    expect(pages(' 2 , 4 ')).toEqual([2, 4])
  })

  it('去重并保持升序', () => {
    expect(pages('3,1,3,2')).toEqual([1, 2, 3])
    expect(pages('1-4,3-6')).toEqual([1, 2, 3, 4, 5, 6])
  })

  it('兼容全角数字与标点', () => {
    expect(pages('１－３，５')).toEqual([1, 2, 3, 5])
    expect(pages('１、２')).toEqual([1, 2])
  })

  it('越界、倒序、非法输入都给出明确错误', () => {
    expect(errorOf('1-11')).toContain('共 10 页')
    expect(errorOf('0')).toContain('从 1 开始')
    expect(errorOf('5-2')).toContain('起始页大于结束页')
    expect(errorOf('abc')).toContain('无法识别')
    expect(errorOf('')).toContain('请输入页码范围')
    expect(errorOf('1--3')).toContain('无法识别')
    expect(errorOf('1.5')).toContain('无法识别')
  })

  it('总页数无效时拒绝解析', () => {
    expect(errorOf('1', 0)).toContain('没有可用的页面')
    expect(errorOf('1', -3)).toContain('没有可用的页面')
  })

  it('单页文档', () => {
    expect(pages('1', 1)).toEqual([1])
    expect(errorOf('2', 1)).toContain('共 1 页')
  })
})

describe('页码列表格式化', () => {
  it('压缩连续页码', () => {
    expect(formatPageList([1, 2, 3, 5])).toBe('1-3,5')
    expect(formatPageList([5, 4, 3])).toBe('3-5')
    expect(formatPageList([2])).toBe('2')
    expect(formatPageList([1, 1, 2])).toBe('1-2')
  })
})
