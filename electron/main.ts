import { BrowserWindow, Menu, app, dialog, ipcMain, protocol, shell } from 'electron'
import type { MenuItemConstructorOptions } from 'electron'
import fs from 'node:fs/promises'
import fsSync from 'node:fs'
import path from 'node:path'
import { registerIpc } from './ipc'
import { cleanupSessionTemp, sweepStaleTemp } from './services/temp'

const isE2E = process.argv.includes('--e2e')
const devServerUrl = process.env.VITE_DEV_SERVER_URL
const isDev = Boolean(devServerUrl)

/** 从命令行参数里取要打开的 PDF（支持把 PDF 拖到 exe 上或关联文件类型） */
function findInitialFile(): string | null {
  for (const arg of process.argv.slice(1)) {
    if (!arg || arg.startsWith('-')) continue
    if (!/\.pdf$/i.test(arg)) continue
    try {
      const absolute = path.resolve(arg)
      if (fsSync.existsSync(absolute)) return absolute
    } catch {
      /* 忽略非法路径 */
    }
  }
  return null
}

const initialFile = isE2E ? null : findInitialFile()

let mainWindow: BrowserWindow | null = null
let isDirty = false
let allowClose = false

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'app',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
      stream: true
    }
  }
])

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.pdf': 'application/pdf',
  '.wasm': 'application/wasm',
  '.bcmap': 'application/octet-stream',
  '.pfb': 'application/octet-stream'
}

/** 生产环境用自定义协议加载界面：比 file:// 更接近普通网页环境，worker / fetch 都更可靠 */
function registerAppProtocol(): void {
  const distDir = path.join(__dirname, '..', 'dist')
  protocol.handle('app', async (request) => {
    try {
      const url = new URL(request.url)
      const relative = decodeURIComponent(url.pathname).replace(/^\/+/, '') || 'index.html'
      const resolved = path.normalize(path.join(distDir, relative))
      if (!resolved.startsWith(path.normalize(distDir))) {
        return new Response('Forbidden', { status: 403 })
      }
      const data = await fs.readFile(resolved)
      const mime = MIME_TYPES[path.extname(resolved).toLowerCase()] ?? 'application/octet-stream'
      return new Response(new Uint8Array(data), {
        status: 200,
        headers: { 'content-type': mime, 'cache-control': 'no-cache' }
      })
    } catch {
      return new Response('Not Found', { status: 404 })
    }
  })
}

function buildMenu(): void {
  const template: MenuItemConstructorOptions[] = [
    {
      label: '编辑',
      submenu: [
        { role: 'undo', label: '撤销' },
        { role: 'redo', label: '重做' },
        { type: 'separator' },
        { role: 'cut', label: '剪切' },
        { role: 'copy', label: '复制' },
        { role: 'paste', label: '粘贴' },
        { role: 'selectAll', label: '全选' }
      ]
    },
    {
      label: '视图',
      submenu: [
        { role: 'reload', label: '重新加载' },
        { role: 'toggleDevTools', label: '开发者工具' },
        { type: 'separator' },
        { role: 'resetZoom', label: '实际大小' },
        { role: 'zoomIn', label: '放大' },
        { role: 'zoomOut', label: '缩小' },
        { type: 'separator' },
        { role: 'togglefullscreen', label: '全屏' }
      ]
    },
    {
      label: '帮助',
      submenu: [
        {
          label: '关于 JustskrPDF',
          click: () => {
            void dialog.showMessageBox({
              type: 'info',
              title: '关于 JustskrPDF',
              message: `JustskrPDF ${app.getVersion()}`,
              detail:
                '本地 PDF 工作台：合并 / 创建 PDF、页面整理、预览与打印。\n' +
                '所有文件均在本机处理，不会上传。\n\n' +
                `Electron ${process.versions.electron} · Chromium ${process.versions.chrome}`,
              buttons: ['知道了'],
              noLink: true
            })
          }
        }
      ]
    }
  ]
  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}

function createWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 1440,
    height: 940,
    minWidth: 1120,
    minHeight: 720,
    show: false,
    title: 'JustskrPDF',
    backgroundColor: '#f4f6fa',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      spellcheck: false
    }
  })

  win.once('ready-to-show', () => win.show())

  win.on('close', (event) => {
    if (!isDirty || allowClose) return
    event.preventDefault()
    const choice = dialog.showMessageBoxSync(win, {
      type: 'warning',
      title: '有未保存的修改',
      message: '当前 PDF 还有未保存的修改，确定要关闭 JustskrPDF 吗？',
      detail: '关闭后未保存的页面调整会丢失。',
      buttons: ['继续编辑', '放弃修改并关闭'],
      defaultId: 0,
      cancelId: 0,
      noLink: true
    })
    if (choice === 1) {
      allowClose = true
      win.close()
    }
  })

  win.on('closed', () => {
    if (mainWindow === win) mainWindow = null
  })

  if (isDev && devServerUrl) {
    void win.loadURL(devServerUrl)
  } else {
    void win.loadURL('app://bundle/index.html')
  }

  return win
}

app.on('web-contents-created', (_event, contents) => {
  contents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })
  contents.on('will-navigate', (event, url) => {
    const allowed = isDev && devServerUrl
      ? url.startsWith(devServerUrl)
      : url.startsWith('app://bundle/') || url.startsWith('file://')
    if (!allowed) event.preventDefault()
  })
})

let quitCleanedUp = false
app.on('will-quit', (event) => {
  // 自检模式没有主窗口，临时目录要留到自检结束
  if (isE2E) return
  if (quitCleanedUp) return
  event.preventDefault()
  quitCleanedUp = true
  void cleanupSessionTemp().finally(() => app.quit())
})

app.whenReady().then(async () => {
  app.setAppUserModelId('com.justskr.pdf')

  if (isE2E) {
    try {
      const { runSelfTest } = await import('./e2e')
      const code = await runSelfTest()
      app.exit(code)
    } catch (err) {
      console.error('[e2e] 自检异常：', err)
      app.exit(1)
    }
    return
  }

  registerAppProtocol()
  buildMenu()

  let setDirtyBridge: (dirty: boolean) => void = () => undefined
  registerIpc(() => mainWindow, {
    setDirty: (dirty) => {
      isDirty = dirty
      setDirtyBridge(dirty)
    }
  })
  ipcMain.handle('app:initial-file', () => initialFile)
  setDirtyBridge = (dirty) => {
    if (!mainWindow || mainWindow.isDestroyed()) return
    mainWindow.setTitle(dirty ? '● JustskrPDF — 有未保存的修改' : 'JustskrPDF')
  }

  void sweepStaleTemp().catch(() => undefined)

  mainWindow = createWindow()
  mainWindow.on('closed', () => {
    mainWindow = null
    // 主窗口关闭即退出，避免打印预览窗口残留时应用退不掉
    if (!isE2E) app.quit()
  })
})

app.on('window-all-closed', () => {
  if (isE2E) return
  if (process.platform !== 'darwin') app.quit()
})

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) {
    mainWindow = createWindow()
  }
})
