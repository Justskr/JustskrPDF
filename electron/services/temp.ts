import fs from 'node:fs/promises'
import fssync from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { randomBytes } from 'node:crypto'

const ROOT = path.join(os.tmpdir(), 'JustskrPDF')
let sessionDir: string | null = null

/** 本次运行专属的临时目录，退出时整体清理 */
export async function getSessionTempDir(): Promise<string> {
  if (!sessionDir) {
    sessionDir = path.join(ROOT, `s-${process.pid}-${Date.now()}`)
    await fs.mkdir(sessionDir, { recursive: true })
  }
  return sessionDir
}

export async function createTempDir(prefix: string): Promise<string> {
  const base = await getSessionTempDir()
  const dir = path.join(base, `${prefix}-${randomBytes(4).toString('hex')}`)
  await fs.mkdir(dir, { recursive: true })
  return dir
}

export async function createTempFile(prefix: string, ext: string): Promise<string> {
  const dir = await getSessionTempDir()
  return path.join(dir, `${prefix}-${randomBytes(4).toString('hex')}.${ext}`)
}

export function isInsideSessionTemp(target: string): boolean {
  if (!sessionDir) return false
  const relative = path.relative(sessionDir, path.resolve(target))
  return relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative)
}

export async function cleanupSessionTemp(): Promise<void> {
  if (!sessionDir) return
  const dir = sessionDir
  sessionDir = null
  await fs.rm(dir, { recursive: true, force: true }).catch(() => undefined)
}

/** 清理上次运行（或异常退出）遗留的临时目录：默认 12 小时前的都删掉 */
export async function sweepStaleTemp(maxAgeMs = 12 * 60 * 60 * 1000): Promise<number> {
  let removed = 0
  try {
    const entries = await fs.readdir(ROOT, { withFileTypes: true })
    const now = Date.now()
    for (const entry of entries) {
      if (!entry.isDirectory()) continue
      const full = path.join(ROOT, entry.name)
      if (sessionDir && full === sessionDir) continue
      try {
        const stat = await fs.stat(full)
        if (now - stat.mtimeMs > maxAgeMs) {
          await fs.rm(full, { recursive: true, force: true })
          removed += 1
        }
      } catch {
        /* 单个目录失败不影响其它 */
      }
    }
  } catch {
    /* 目录不存在时忽略 */
  }
  return removed
}

export function ensureDirSync(dir: string): void {
  fssync.mkdirSync(dir, { recursive: true })
}
