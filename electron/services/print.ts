import { BrowserWindow } from 'electron'
import fs from 'node:fs/promises'
import path from 'node:path'
import { createTempDir } from './temp'
import { waitForAssets } from './htmlPdf'
import type { PrintPageImage, PrintRequest, PrintResult } from '../../src/shared/types'
import { MAX_PRINT_PAGES, PRINT_BYTES_BUDGET } from '../../src/shared/types'

function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

/**
 * 生成打印用的 HTML。
 * 一次打印任务使用统一纸张尺寸（取第一页尺寸），其余页面等比缩放居中——
 * 这与系统打印的行为一致：纸张在 Windows 打印对话框里选择，内容自动适配。
 */
export function buildPrintHtml(pages: PrintPageImage[], title: string): string {
  const pageWidth = Math.max(1, Math.round(pages[0].widthPt * 100) / 100)
  const pageHeight = Math.max(1, Math.round(pages[0].heightPt * 100) / 100)
  // 稍微收一点高度，避免 1pt 误差额外挤出一张空白页
  const safeHeight = Math.max(1, pageHeight - 0.4)

  const sheets = pages.map((page, index) =>
    `<section class="sheet">` +
      `<img src="${page.dataUrl}" alt="第 ${index + 1} 页">` +
    `</section>`
  )

  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data: blob:; style-src 'unsafe-inline'">
<title>${escapeHtml(title)}</title>
<style>
  @page { size: ${pageWidth}pt ${pageHeight}pt; margin: 0; }
  html, body { margin: 0; padding: 0; background: #fff; }
  body { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .sheet {
    display: flex;
    align-items: center;
    justify-content: center;
    overflow: hidden;
    background: #fff;
    width: ${pageWidth}pt;
    height: ${safeHeight}pt;
    break-after: page;
    page-break-after: always;
    break-inside: avoid;
  }
  .sheet:last-child { break-after: auto; page-break-after: auto; }
  .sheet img { display: block; max-width: 100%; max-height: 100%; }
  @media screen {
    body { background: #eef1f6; padding: 18px 0; }
    .sheet { margin: 0 auto 18px; box-shadow: 0 8px 26px rgba(15, 23, 42, 0.16); }
  }
</style>
</head>
<body>
${sheets.join('\n')}
</body>
</html>`
}

export function validatePrintPages(pages: PrintPageImage[]): string | null {
  if (!Array.isArray(pages) || pages.length === 0) return '没有可打印的页面'
  if (pages.length > MAX_PRINT_PAGES) {
    return `单次最多打印 ${MAX_PRINT_PAGES} 页，请分批打印`
  }
  let bytes = 0
  for (const page of pages) {
    if (typeof page.dataUrl !== 'string' || !/^data:image\/(png|jpeg);base64,/.test(page.dataUrl)) {
      return '打印页面图像数据无效'
    }
    if (!(page.widthPt > 0) || !(page.heightPt > 0)) return '页面尺寸无效'
    bytes += page.dataUrl.length
  }
  if (bytes > PRINT_BYTES_BUDGET) {
    return `打印图像总量过大（约 ${Math.round(bytes / 1024 / 1024)} MB），请减少页数后分批打印`
  }
  return null
}

async function writePrintHtml(pages: PrintPageImage[], title: string): Promise<{ htmlPath: string; dir: string }> {
  const dir = await createTempDir('print')
  const htmlPath = path.join(dir, 'print.html')
  await fs.writeFile(htmlPath, buildPrintHtml(pages, title), 'utf8')
  return { htmlPath, dir }
}

/**
 * 打开一个真实的打印预览窗口，并调用系统打印对话框。
 * 用户可以在这里选择打印机、纸张、双面等 Windows 支持的设置。
 */
export async function printPages(request: PrintRequest, parent: BrowserWindow | null): Promise<PrintResult> {
  const invalid = validatePrintPages(request?.pages)
  if (invalid) return { ok: false, error: invalid }

  const jobName = request.jobName || 'JustskrPDF 文档'
  const { htmlPath, dir } = await writePrintHtml(request.pages, jobName)

  const win = new BrowserWindow({
    width: 1080,
    height: 880,
    show: true,
    title: `打印预览 - ${jobName}`,
    autoHideMenuBar: true,
    backgroundColor: '#eef1f6',
    parent: parent ?? undefined,
    webPreferences: { sandbox: true, contextIsolation: true, javascript: true }
  })
  win.setMenuBarVisibility(false)

  try {
    await win.loadFile(htmlPath)
    await waitForAssets(win)

    const result = await new Promise<PrintResult>((resolve) => {
      let settled = false
      const finish = (value: PrintResult) => {
        if (settled) return
        settled = true
        resolve(value)
      }
      const timer = setTimeout(() => finish({ ok: false, error: '打印超时：5 分钟内未完成' }), 5 * 60 * 1000)
      try {
        win.webContents.print(
          { silent: false, printBackground: true, margins: { marginType: 'none' }, copies: 1 },
          (success, failureReason) => {
            clearTimeout(timer)
            if (success) {
              finish({ ok: true })
            } else {
              finish({
                ok: false,
                canceled: /cancel/i.test(failureReason ?? ''),
                error: failureReason || '打印未完成'
              })
            }
          }
        )
      } catch (err) {
        clearTimeout(timer)
        finish({ ok: false, error: `无法调用系统打印：${err instanceof Error ? err.message : String(err)}` })
      }
    })

    setTimeout(() => {
      try { if (!win.isDestroyed()) win.close() } catch { /* ignore */ }
    }, 1200)
    return result
  } catch (err) {
    try { if (!win.isDestroyed()) win.close() } catch { /* ignore */ }
    return { ok: false, error: `无法打开打印预览：${err instanceof Error ? err.message : String(err)}` }
  } finally {
    setTimeout(() => { void fs.rm(dir, { recursive: true, force: true }).catch(() => undefined) }, 60000)
  }
}
