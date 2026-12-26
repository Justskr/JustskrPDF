import * as pdfjsLib from 'pdfjs-dist'
import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'

const workerSrc = new URL(workerUrl, window.location.href).toString()
pdfjsLib.GlobalWorkerOptions.workerSrc = workerSrc

const CMAP_URL = new URL('cmaps/', document.baseURI).toString()
const STANDARD_FONT_URL = new URL('standard_fonts/', document.baseURI).toString()

export type { PDFDocumentProxy, PDFPageProxy }

export interface LoadProgress {
  loaded: number
  total: number
}

export async function openPdfDocument(
  data: Uint8Array,
  onProgress?: (progress: LoadProgress) => void
): Promise<PDFDocumentProxy> {
  const task = pdfjsLib.getDocument({
    data,
    cMapUrl: CMAP_URL,
    cMapPacked: true,
    standardFontDataUrl: STANDARD_FONT_URL,
    isEvalSupported: false,
    useSystemFonts: true
  })
  if (onProgress) {
    task.onProgress = (progress: { loaded: number; total: number }) => {
      onProgress({ loaded: progress.loaded, total: progress.total })
    }
  }
  return task.promise
}

function totalRotation(page: PDFPageProxy, extra: number): number {
  return (((page.rotate ?? 0) + extra) % 360 + 360) % 360
}

/** 页面在“额外旋转”之后的物理尺寸（pt） */
export async function getPageSize(
  doc: PDFDocumentProxy,
  sourceIndex: number,
  rotation: number
): Promise<{ width: number; height: number }> {
  const page = await doc.getPage(sourceIndex + 1)
  const viewport = page.getViewport({ scale: 1, rotation: totalRotation(page, rotation) })
  return { width: viewport.width, height: viewport.height }
}

async function renderInto(doc: PDFDocumentProxy, sourceIndex: number, rotation: number, scale: number) {
  const page = await doc.getPage(sourceIndex + 1)
  const viewport = page.getViewport({ scale, rotation: totalRotation(page, rotation) })
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(viewport.width))
  canvas.height = Math.max(1, Math.round(viewport.height))
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('无法创建画布上下文')
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  await page.render({ canvasContext: ctx, viewport }).promise
  return { canvas, page, viewport }
}

/** 把某一页渲染到目标 canvas（先离屏渲染再贴图，避免同一 canvas 上并发 render 冲突） */
export async function renderPageToCanvas(
  doc: PDFDocumentProxy,
  sourceIndex: number,
  rotation: number,
  scale: number,
  target: HTMLCanvasElement
): Promise<void> {
  const dpr = Math.min(2, Math.max(1, window.devicePixelRatio || 1))
  const { canvas, viewport } = await renderInto(doc, sourceIndex, rotation, scale * dpr)
  target.width = canvas.width
  target.height = canvas.height
  target.style.width = `${Math.round(viewport.width / dpr)}px`
  target.style.height = `${Math.round(viewport.height / dpr)}px`
  const ctx = target.getContext('2d')
  if (!ctx) throw new Error('无法创建画布上下文')
  ctx.clearRect(0, 0, target.width, target.height)
  ctx.drawImage(canvas, 0, 0)
}

/** 导出为打印用的图片（JPEG data URL），同时返回该页真实尺寸 */
export async function renderPageToImage(
  doc: PDFDocumentProxy,
  sourceIndex: number,
  rotation: number,
  scale: number
): Promise<{ dataUrl: string; widthPt: number; heightPt: number }> {
  const page = await doc.getPage(sourceIndex + 1)
  const rot = totalRotation(page, rotation)
  const unit = page.getViewport({ scale: 1, rotation: rot })
  const { canvas } = await renderInto(doc, sourceIndex, rotation, scale)
  return {
    dataUrl: canvas.toDataURL('image/jpeg', 0.92),
    widthPt: unit.width,
    heightPt: unit.height
  }
}

// ---- 缩略图：并发受限的渲染队列 + 按文档缓存 ----
let activeTasks = 0
const pendingTasks: Array<() => void> = []
const MAX_CONCURRENT = 2

function enqueue<T>(task: () => Promise<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const run = () => {
      activeTasks += 1
      task()
        .then(resolve, reject)
        .finally(() => {
          activeTasks -= 1
          const next = pendingTasks.shift()
          if (next) next()
        })
    }
    if (activeTasks < MAX_CONCURRENT) run()
    else pendingTasks.push(run)
  })
}

const thumbCache = new WeakMap<PDFDocumentProxy, Map<string, string>>()

export async function getThumbnail(
  doc: PDFDocumentProxy,
  sourceIndex: number,
  rotation: number,
  width = 168
): Promise<string> {
  let cache = thumbCache.get(doc)
  if (!cache) {
    cache = new Map<string, string>()
    thumbCache.set(doc, cache)
  }
  const key = `${sourceIndex}|${rotation}|${width}`
  const hit = cache.get(key)
  if (hit) return hit
  const dataUrl = await enqueue(async () => {
    const page = await doc.getPage(sourceIndex + 1)
    const rot = totalRotation(page, rotation)
    const unit = page.getViewport({ scale: 1, rotation: rot })
    const scale = width / unit.width
    const viewport = page.getViewport({ scale, rotation: rot })
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(viewport.width))
    canvas.height = Math.max(1, Math.round(viewport.height))
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('无法创建画布上下文')
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    await page.render({ canvasContext: ctx, viewport }).promise
    return canvas.toDataURL('image/jpeg', 0.8)
  })
  cache.set(key, dataUrl)
  return dataUrl
}
