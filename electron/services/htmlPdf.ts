import { BrowserWindow } from 'electron'
import fs from 'node:fs/promises'
import path from 'node:path'
import { createTempDir } from './temp'

export interface HtmlToPdfOptions {
  pageSize?: 'A4' | 'A3' | 'Letter' | 'Legal' | 'Tabloid'
  landscape?: boolean
  preferCSSPageSize?: boolean
}

/** 等待页面里的图片与字体就绪，避免打印/转 PDF 时缺图 */
export async function waitForAssets(win: BrowserWindow, timeoutMs = 20000): Promise<void> {
  const script = `(async () => {
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    try { if (document.fonts && document.fonts.ready) await document.fonts.ready } catch (e) {}
    const images = Array.from(document.images || []);
    await Promise.all(images.map((img) => {
      // complete 也包括已经失败的图片；此时 load/error 事件已经触发，不能再等待。
      if (img.complete) return Promise.resolve();
      return new Promise((resolve) => {
        img.addEventListener('load', resolve, { once: true });
        img.addEventListener('error', resolve, { once: true });
      });
    }));
    await wait(120);
    return true;
  })()`
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    await Promise.race([
      win.webContents.executeJavaScript(script, true).catch(() => undefined),
      new Promise((resolve) => { timer = setTimeout(resolve, timeoutMs) })
    ])
  } finally {
    if (timer) clearTimeout(timer)
  }
}

/**
 * 把一段 HTML 渲染成 PDF（用于 Office 文档的近似转换与自检）。
 * 使用隐藏窗口 + Chromium 打印引擎，结果与打印预览一致。
 */
export async function htmlToPdf(html: string, outPath: string, options: HtmlToPdfOptions = {}): Promise<void> {
  const dir = await createTempDir('html')
  const htmlPath = path.join(dir, 'document.html')
  await fs.writeFile(htmlPath, html, 'utf8')

  const win = new BrowserWindow({
    show: false,
    width: 1280,
    height: 960,
    webPreferences: { sandbox: true, contextIsolation: true, javascript: true }
  })

  try {
    await win.loadFile(htmlPath)
    await waitForAssets(win)
    const data = await win.webContents.printToPDF({
      printBackground: true,
      preferCSSPageSize: options.preferCSSPageSize ?? true,
      pageSize: options.pageSize ?? 'A4',
      landscape: options.landscape ?? false,
      margins: { top: 0, bottom: 0, left: 0, right: 0 }
    })
    await fs.mkdir(path.dirname(outPath), { recursive: true })
    await fs.writeFile(outPath, data)
  } finally {
    if (!win.isDestroyed()) win.destroy()
    await fs.rm(dir, { recursive: true, force: true }).catch(() => undefined)
  }
}
