/**
 * 页码范围解析与校验（打印、提取页面共用）。
 * 支持：1-3,5 / 1-3 5 / 全角数字与标点。
 */

export type PageRangeResult =
  | { ok: true; pages: number[] }
  | { ok: false; error: string }

const FULL_WIDTH_MAP: Record<string, string> = {
  '０': '0', '１': '1', '２': '2', '３': '3', '４': '4',
  '５': '5', '６': '6', '７': '7', '８': '8', '９': '9',
  '－': '-', '—': '-', '–': '-', '～': '-', '~': '-', '−': '-',
  '，': ',', '、': ',', '；': ',', '　': ' '
}

export function normalizeInput(input: string): string {
  return String(input ?? '').replace(/[０-９－—–～~−，、；　]/g, (ch) => FULL_WIDTH_MAP[ch] ?? ch).trim()
}

/**
 * 解析页码范围。
 * @param input 用户输入，例如 "1-3,5"
 * @param totalPages 文档总页数，必须为正整数
 */
export function parsePageRanges(input: string, totalPages: number): PageRangeResult {
  if (!Number.isInteger(totalPages) || totalPages < 1) {
    return { ok: false, error: '当前文档没有可用的页面' }
  }
  const normalized = normalizeInput(input)
  if (!normalized) {
    return { ok: false, error: '请输入页码范围，例如 1-3,5' }
  }

  const tokens = normalized.split(/[,;\s]+/).filter(Boolean)
  if (tokens.length === 0) {
    return { ok: false, error: '请输入页码范围，例如 1-3,5' }
  }

  const pages = new Set<number>()
  for (const token of tokens) {
    const match = /^(\d+)(?:\s*-\s*(\d+))?$/.exec(token)
    if (!match) {
      return { ok: false, error: `无法识别“${token}”，请使用 1-3 或 5 这样的写法` }
    }
    const start = Number(match[1])
    const end = match[2] === undefined ? start : Number(match[2])
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end)) {
      return { ok: false, error: `“${token}”不是有效的页码` }
    }
    if (start < 1 || end < 1) {
      return { ok: false, error: '页码从 1 开始，不能小于 1' }
    }
    if (start > end) {
      return { ok: false, error: `“${token}”的起始页大于结束页` }
    }
    if (end > totalPages) {
      return { ok: false, error: `“${token}”超出范围，当前文档共 ${totalPages} 页` }
    }
    for (let p = start; p <= end; p++) pages.add(p)
  }

  if (pages.size === 0) {
    return { ok: false, error: '请输入页码范围，例如 1-3,5' }
  }
  return { ok: true, pages: [...pages].sort((a, b) => a - b) }
}

/** 把页码数组压缩成 "1-3,5" 形式，便于回显 */
export function formatPageList(pages: number[]): string {
  const sorted = [...new Set(pages)].sort((a, b) => a - b)
  const parts: string[] = []
  let index = 0
  while (index < sorted.length) {
    const start = sorted[index]
    let end = start
    while (index + 1 < sorted.length && sorted[index + 1] === end + 1) {
      index += 1
      end = sorted[index]
    }
    parts.push(start === end ? String(start) : `${start}-${end}`)
    index += 1
  }
  return parts.join(',')
}
