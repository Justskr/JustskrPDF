import { contextBridge, ipcRenderer, webUtils } from 'electron'
import type { IpcRendererEvent } from 'electron'
import type { JustskrApi, TaskProgress } from '../src/shared/types'

const api: JustskrApi = {
  capabilities: () => ipcRenderer.invoke('system:capabilities'),
  initialFile: () => ipcRenderer.invoke('app:initial-file'),
  pickInputFiles: () => ipcRenderer.invoke('dialog:pick-input-files'),
  pickPdf: () => ipcRenderer.invoke('dialog:pick-pdf'),
  pickOutputPdf: (defaultName: string) => ipcRenderer.invoke('dialog:save-pdf', defaultName),
  pickDirectory: (title?: string) => ipcRenderer.invoke('dialog:pick-directory', title),
  inspectPaths: (paths: string[]) => ipcRenderer.invoke('fs:inspect', paths),
  getPathForFile: (file: File) => {
    try {
      return webUtils.getPathForFile(file) ?? ''
    } catch {
      return ''
    }
  },
  readFile: (path: string) => ipcRenderer.invoke('fs:read-file', path),
  mergePdfs: (request) => ipcRenderer.invoke('pdf:merge', request),
  applyEdits: (request) => ipcRenderer.invoke('pdf:apply-edits', request),
  splitPdf: (request) => ipcRenderer.invoke('pdf:split', request),
  buildTempPdf: (request) => ipcRenderer.invoke('pdf:build-temp', request),
  printPages: (request) => ipcRenderer.invoke('print:pages', request),
  openPath: (target: string) => ipcRenderer.invoke('system:open-path', target),
  showItemInFolder: (target: string) => ipcRenderer.invoke('system:show-item', target),
  setDirty: (dirty: boolean) => ipcRenderer.send('app:set-dirty', dirty),
  onProgress: (listener: (progress: TaskProgress) => void) => {
    const handler = (_event: IpcRendererEvent, data: TaskProgress) => listener(data)
    ipcRenderer.on('task:progress', handler)
    return () => {
      ipcRenderer.removeListener('task:progress', handler)
    }
  }
}

contextBridge.exposeInMainWorld('justskr', api)
