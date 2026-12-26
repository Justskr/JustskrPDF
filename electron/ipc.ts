import { BrowserWindow, app, dialog, ipcMain, shell } from 'electron'
import type { OpenDialogOptions, SaveDialogOptions } from 'electron'
import fs from 'node:fs/promises'
import path from 'node:path'
import { FILE_DIALOG_FILTERS, detectKind, getBaseName, getExtension, unsupportedReason } from '../src/shared/fileTypes'
import { mergePdfs, applyEdits, splitPdf, buildTempPdf } from './services/pdfService'
import { printPages } from './services/print'
import { findLibreOffice } from './services/office'
import { isInsideSessionTemp } from './services/temp'
import type {
  ApplyEditsRequest,
  BuildTempRequest,
  Capabilities,
  MergeRequest,
  PickedFile,
  PrintRequest,
  SplitRequest,
  TaskProgress
} from '../src/shared/types'

const MAX_READ_BYTES = 1.2 * 1024 * 1024 * 1024

async function inspectFile(filePath: string): Promise<PickedFile | null> {
  if (typeof filePath !== 'string' || filePath.trim() === '') return null
  const absolute = path.resolve(filePath)
  const kind = detectKind(absolute)
  const base: Omit<PickedFile, 'size'> = {
    path: absolute,
    name: getBaseName(absolute),
    ext: getExtension(absolute),
    kind
  }
  let size = 0
  try {
    const stat = await fs.stat(absolute)
    if (!stat.isFile()) return null
    size = stat.size
  } catch {
    return { ...base, size: 0, problem: '文件不存在或无法访问' }
  }
  let problem: string | undefined
  if (kind === null) problem = unsupportedReason(absolute)
  else if (size === 0) problem = '文件是空的（0 字节）'
  return { ...base, size, problem }
}

export function registerIpc(getWindow: () => BrowserWindow | null, hooks: { setDirty: (dirty: boolean) => void }): void {
  const openDialog = (options: OpenDialogOptions) => {
    const win = getWindow()
    return win ? dialog.showOpenDialog(win, options) : dialog.showOpenDialog(options)
  }
  const saveDialog = (options: SaveDialogOptions) => {
    const win = getWindow()
    return win ? dialog.showSaveDialog(win, options) : dialog.showSaveDialog(options)
  }

  const report = (progress: TaskProgress) => {
    const win = getWindow()
    if (win && !win.isDestroyed()) win.webContents.send('task:progress', progress)
  }

  ipcMain.handle('system:capabilities', async (): Promise<Capabilities> => {
    const libreOfficePath = await findLibreOffice()
    return {
      libreOffice: { available: Boolean(libreOfficePath), path: libreOfficePath ?? undefined },
      officeFallback: true,
      helper: '所有文件都在本机处理，不会上传到网络',
      versions: {
        app: app.getVersion(),
        electron: process.versions.electron ?? '',
        chrome: process.versions.chrome ?? '',
        node: process.versions.node ?? ''
      }
    }
  })

  ipcMain.handle('dialog:pick-input-files', async (): Promise<PickedFile[]> => {
    const result = await openDialog({
      title: '选择要合并或转换的文件',
      buttonLabel: '添加',
      properties: ['openFile', 'multiSelections'],
      filters: FILE_DIALOG_FILTERS
    })
    if (result.canceled) return []
    const files = await Promise.all(result.filePaths.map(inspectFile))
    return files.filter((file): file is PickedFile => file !== null)
  })

  ipcMain.handle('dialog:pick-pdf', async (): Promise<PickedFile | null> => {
    const result = await openDialog({
      title: '打开 PDF',
      buttonLabel: '打开',
      properties: ['openFile'],
      filters: [{ name: 'PDF 文件', extensions: ['pdf'] }]
    })
    if (result.canceled || result.filePaths.length === 0) return null
    return inspectFile(result.filePaths[0])
  })

  ipcMain.handle('dialog:save-pdf', async (_event, defaultName: unknown): Promise<string | null> => {
    const name = typeof defaultName === 'string' && defaultName.trim() ? defaultName.trim() : 'JustskrPDF 输出.pdf'
    const safeName = name.toLowerCase().endsWith('.pdf') ? name : `${name}.pdf`
    const result = await saveDialog({
      title: '保存 PDF',
      buttonLabel: '保存',
      defaultPath: path.join(app.getPath('documents'), safeName),
      filters: [{ name: 'PDF 文件', extensions: ['pdf'] }]
    })
    if (result.canceled || !result.filePath) return null
    return result.filePath.toLowerCase().endsWith('.pdf') ? result.filePath : `${result.filePath}.pdf`
  })

  ipcMain.handle('dialog:pick-directory', async (_event, title: unknown): Promise<string | null> => {
    const result = await openDialog({
      title: typeof title === 'string' ? title : '选择保存文件夹',
      buttonLabel: '选择文件夹',
      properties: ['openDirectory', 'createDirectory']
    })
    if (result.canceled || result.filePaths.length === 0) return null
    return result.filePaths[0]
  })

  ipcMain.handle('fs:inspect', async (_event, paths: unknown): Promise<PickedFile[]> => {
    if (!Array.isArray(paths)) return []
    const list = paths.filter((item): item is string => typeof item === 'string').slice(0, 200)
    const files = await Promise.all(list.map(inspectFile))
    return files.filter((file): file is PickedFile => file !== null)
  })

  ipcMain.handle('fs:read-file', async (_event, filePath: unknown): Promise<ArrayBuffer> => {
    if (typeof filePath !== 'string') throw new Error('文件路径无效')
    const absolute = path.resolve(filePath)
    const ext = getExtension(absolute)
    const allowed = ['pdf', 'png', 'jpg', 'jpeg'].includes(ext) || isInsideSessionTemp(absolute)
    if (!allowed) throw new Error('不允许读取该类型的文件')
    const stat = await fs.stat(absolute).catch(() => null)
    if (!stat || !stat.isFile()) throw new Error('文件不存在')
    if (stat.size > MAX_READ_BYTES) throw new Error('文件超过 1.2 GB，暂不支持打开')
    const buffer = await fs.readFile(absolute)
    return buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength) as ArrayBuffer
  })

  ipcMain.handle('pdf:merge', async (_event, request: MergeRequest) => {
    return mergePdfs(request, (progress) => {
      report({ task: 'merge', index: progress.index, percent: progress.percent, message: progress.message, status: 'running' })
    })
  })

  ipcMain.handle('pdf:apply-edits', async (_event, request: ApplyEditsRequest) => {
    report({ task: 'save', percent: 30, message: '正在写入新的 PDF', status: 'running' })
    const result = await applyEdits(request)
    report({ task: 'save', percent: 100, message: result.ok ? '已保存' : result.error, status: result.ok ? 'done' : 'error' })
    return result
  })

  ipcMain.handle('pdf:split', async (_event, request: SplitRequest) => {
    report({ task: 'save', percent: 20, message: '正在拆分页面', status: 'running' })
    const result = await splitPdf(request)
    report({ task: 'save', percent: 100, message: result.ok ? '拆分完成' : result.error, status: result.ok ? 'done' : 'error' })
    return result
  })

  ipcMain.handle('pdf:build-temp', async (_event, request: BuildTempRequest) => buildTempPdf(request))

  ipcMain.handle('print:pages', async (_event, request: PrintRequest) => {
    report({ task: 'print', percent: 90, message: '正在准备打印任务', status: 'running' })
    const result = await printPages(request, getWindow())
    report({
      task: 'print',
      percent: 100,
      message: result.ok ? '打印任务已提交' : result.error,
      status: result.ok ? 'done' : 'error'
    })
    return result
  })

  ipcMain.handle('system:open-path', async (_event, target: unknown) => {
    if (typeof target !== 'string') return
    await shell.openPath(target)
  })

  ipcMain.handle('system:show-item', async (_event, target: unknown) => {
    if (typeof target !== 'string') return
    shell.showItemInFolder(target)
  })

  ipcMain.on('app:set-dirty', (_event, dirty: unknown) => {
    hooks.setDirty(Boolean(dirty))
  })
}
