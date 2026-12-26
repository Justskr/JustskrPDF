/**
 * 首页「最近 / 星标」文件的本地持久化。
 * 只存路径、名称、大小、打开时间与星标状态；文件内容从不离开本机。
 */

export interface RecentFile {
  path: string
  name: string
  size: number
  openedAt: number
  starred: boolean
}

export type HomeViewMode = 'list' | 'grid'

const RECENT_KEY = 'justskrpdf.recent.v1'
const VIEW_KEY = 'justskrpdf.home-view.v1'
export const RECENT_EVENT = 'justskrpdf:recent-changed'
const MAX_RECENT = 30

function read(): RecentFile[] {
  try {
    const raw = window.localStorage.getItem(RECENT_KEY)
    if (!raw) return []
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed
      .filter((item): item is Partial<RecentFile> => Boolean(item) && typeof item === 'object')
      .filter((item) => typeof item.path === 'string' && typeof item.name === 'string')
      .map((item) => ({
        path: item.path as string,
        name: item.name as string,
        size: typeof item.size === 'number' && Number.isFinite(item.size) ? item.size : 0,
        openedAt: typeof item.openedAt === 'number' ? item.openedAt : 0,
        starred: Boolean(item.starred)
      }))
      .slice(0, MAX_RECENT)
  } catch {
    return []
  }
}

function write(list: RecentFile[]): void {
  try {
    window.localStorage.setItem(RECENT_KEY, JSON.stringify(list.slice(0, MAX_RECENT)))
    window.dispatchEvent(new Event(RECENT_EVENT))
  } catch {
    /* 隐私模式或存储已满时静默降级：本次会话内仍可使用 */
  }
}

export function loadRecent(): RecentFile[] {
  return read()
}

/** 记录一次打开；重复打开置顶并保留星标，返回最新列表 */
export function addRecent(path: string, name: string, size = 0): RecentFile[] {
  const list = read()
  const existing = list.find((item) => item.path.toLowerCase() === path.toLowerCase())
  const next: RecentFile = {
    path,
    name,
    size: size || existing?.size || 0,
    openedAt: Date.now(),
    starred: existing?.starred ?? false
  }
  const rest = list.filter((item) => item.path.toLowerCase() !== path.toLowerCase())
  write([next, ...rest])
  return [next, ...rest]
}

export function removeRecent(paths: readonly string[]): RecentFile[] {
  const wanted = new Set(paths.map((path) => path.toLowerCase()))
  const list = read().filter((item) => !wanted.has(item.path.toLowerCase()))
  write(list)
  return list
}

export function setStarred(path: string, starred: boolean): RecentFile[] {
  const list = read().map((item) =>
    item.path.toLowerCase() === path.toLowerCase() ? { ...item, starred } : item
  )
  write(list)
  return list
}

export function clearRecent(): RecentFile[] {
  write([])
  return []
}

export function loadHomeViewMode(): HomeViewMode {
  try {
    return window.localStorage.getItem(VIEW_KEY) === 'grid' ? 'grid' : 'list'
  } catch {
    return 'list'
  }
}

export function saveHomeViewMode(mode: HomeViewMode): void {
  try {
    window.localStorage.setItem(VIEW_KEY, mode)
  } catch {
    /* ignore */
  }
}

/** 中文相对时间：今天 HH:MM / 昨天 / M月D日 / YYYY年M月D日 */
export function formatRelativeTime(timestamp: number, now = Date.now()): string {
  if (!timestamp) return '—'
  const date = new Date(timestamp)
  const today = new Date(now)
  const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
  const dayDiff = Math.round((startOfDay(today) - startOfDay(date)) / 86_400_000)
  const pad = (value: number) => String(value).padStart(2, '0')
  const clock = `${pad(date.getHours())}:${pad(date.getMinutes())}`
  if (dayDiff <= 0) return `今天 ${clock}`
  if (dayDiff === 1) return `昨天 ${clock}`
  if (date.getFullYear() === today.getFullYear()) return `${date.getMonth() + 1}月${date.getDate()}日`
  return `${date.getFullYear()}年${date.getMonth() + 1}月${date.getDate()}日`
}

export function fileExt(name: string): string {
  const dot = name.lastIndexOf('.')
  return dot >= 0 ? name.slice(dot + 1).toUpperCase() : 'PDF'
}
