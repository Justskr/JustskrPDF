import { useCallback, useEffect, useRef, useState } from 'react'
import type { Capabilities, PickedFile } from '@shared/types'
import { api, errorMessage, fileNameOf, hasDesktopApi, newId } from './lib/api'
import { openPdfDocument } from './lib/pdf'
import { addRecent } from './lib/recent'
import type { LoadedDoc, PageItem, ToastAction, ToastItem, ToastKind, View } from './types'
import { TopBar } from './components/TopBar'
import { HomeView } from './components/HomeView'
import { MergeView } from './components/MergeView'
import { OrganizeView } from './components/OrganizeView'
import { Icon } from './components/Icons'

export default function App() {
  const [view, setView] = useState<View>('home')
  const [mergeSeed, setMergeSeed] = useState<'create' | 'merge'>('merge')
  const [doc, setDocState] = useState<LoadedDoc | null>(null)
  const [dirty, setDirty] = useState(false)
  const [loading, setLoading] = useState<{ name: string; percent: number } | null>(null)
  const [capabilities, setCapabilities] = useState<Capabilities | null>(null)
  const [toasts, setToasts] = useState<ToastItem[]>([])
  const [incoming, setIncoming] = useState<PickedFile[] | null>(null)
  const [historyLen, setHistoryLen] = useState(0)
  const [futureLen, setFutureLen] = useState(0)

  const docRef = useRef<LoadedDoc | null>(null)
  const historyRef = useRef<PageItem[][]>([])
  const futureRef = useRef<PageItem[][]>([])

  const setDoc = (next: LoadedDoc | null) => {
    docRef.current = next
    setDocState(next)
  }

  const notify = useCallback((message: string, kind: ToastKind = 'info', action?: ToastAction) => {
    const item: ToastItem = { id: newId(), kind, message, action }
    setToasts((list) => [...list, item])
    window.setTimeout(() => {
      setToasts((list) => list.filter((entry) => entry.id !== item.id))
    }, kind === 'error' ? 8000 : 5000)
  }, [])

  useEffect(() => {
    if (!hasDesktopApi()) return
    api.capabilities().then(setCapabilities).catch(() => undefined)
  }, [])

  useEffect(() => {
    if (!hasDesktopApi()) return
    api.setDirty(dirty)
  }, [dirty])

  const openPdf = useCallback(
    async (filePath: string): Promise<boolean> => {
      setLoading({ name: fileNameOf(filePath), percent: 0 })
      try {
        const buffer = await api.readFile(filePath)
        // pdf.js 可能把 buffer transfer 给 worker，之后会被 detach，先缓存大小
        const fileSize = buffer.byteLength
        const proxy = await openPdfDocument(new Uint8Array(buffer), ({ loaded, total }) => {
          setLoading({
            name: fileNameOf(filePath),
            percent: total > 0 ? Math.min(99, Math.round((loaded / total) * 100)) : 40
          })
        })
        if (proxy.numPages === 0) {
          await proxy.destroy()
          throw new Error('这个 PDF 没有可显示的页面')
        }
        addRecent(filePath, fileNameOf(filePath), fileSize)
        const previous = docRef.current
        historyRef.current = []
        futureRef.current = []
        setHistoryLen(0)
        setFutureLen(0)
        setDoc({
          path: filePath,
          name: fileNameOf(filePath),
          pageCount: proxy.numPages,
          pages: Array.from({ length: proxy.numPages }, (_, index) => ({
            id: newId(),
            sourceIndex: index,
            rotation: 0
          })),
          doc: proxy
        })
        setDirty(false)
        setView('organize')
        if (previous) {
          previous.doc.destroy().catch(() => undefined)
        }
        return true
      } catch (err) {
        notify(`无法打开「${fileNameOf(filePath)}」：${errorMessage(err)}`, 'error')
        return false
      } finally {
        setLoading(null)
      }
    },
    [notify]
  )

  const openPdfDialog = useCallback(async () => {
    try {
      const picked = await api.pickPdf()
      if (!picked) return
      if (picked.problem) {
        notify(picked.problem, 'error')
        return
      }
      await openPdf(picked.path)
    } catch (err) {
      notify(`打开文件失败：${errorMessage(err)}`, 'error')
    }
  }, [notify, openPdf])

  // 命令行 / 文件关联传入的 PDF 直接打开
  const initialOpenedRef = useRef(false)
  useEffect(() => {
    if (initialOpenedRef.current || !hasDesktopApi()) return
    initialOpenedRef.current = true
    api
      .initialFile()
      .then((file) => {
        if (file) void openPdf(file)
      })
      .catch(() => undefined)
  }, [openPdf])

  const startMerge = useCallback(
    async (mode: 'create' | 'merge') => {
      setMergeSeed(mode)
      setView('merge')
      try {
        const files = await api.pickInputFiles()
        if (files.length > 0) setIncoming(files)
      } catch (err) {
        notify(`选择文件失败：${errorMessage(err)}`, 'error')
      }
    },
    [notify]
  )

  const applyPages = useCallback((updater: (pages: PageItem[]) => PageItem[]) => {
    const current = docRef.current
    if (!current) return
    const next = updater(current.pages)
    if (next === current.pages) return
    historyRef.current = [...historyRef.current.slice(-49), current.pages]
    futureRef.current = []
    setHistoryLen(historyRef.current.length)
    setFutureLen(0)
    setDirty(true)
    setDoc({ ...current, pages: next })
  }, [])

  const undo = useCallback(() => {
    const current = docRef.current
    if (!current || historyRef.current.length === 0) return
    const previous = historyRef.current[historyRef.current.length - 1]
    historyRef.current = historyRef.current.slice(0, -1)
    futureRef.current = [current.pages, ...futureRef.current].slice(0, 50)
    setHistoryLen(historyRef.current.length)
    setFutureLen(futureRef.current.length)
    setDirty(true)
    setDoc({ ...current, pages: previous })
  }, [])

  const redo = useCallback(() => {
    const current = docRef.current
    if (!current || futureRef.current.length === 0) return
    const next = futureRef.current[0]
    futureRef.current = futureRef.current.slice(1)
    historyRef.current = [...historyRef.current.slice(-49), current.pages]
    setHistoryLen(historyRef.current.length)
    setFutureLen(futureRef.current.length)
    setDirty(true)
    setDoc({ ...current, pages: next })
  }, [])

  // 拖放：单个 PDF 直接打开，其它情况进入合并列表
  useEffect(() => {
    const handleDragOver = (event: DragEvent) => {
      if (event.dataTransfer?.types.includes('Files')) {
        event.preventDefault()
        event.dataTransfer.dropEffect = 'copy'
      }
    }
    const handleDrop = async (event: DragEvent) => {
      const files = Array.from(event.dataTransfer?.files ?? [])
      if (files.length === 0) return
      event.preventDefault()
      const paths = files.map((file) => api.getPathForFile(file)).filter(Boolean)
      if (paths.length === 0) {
        notify('无法获取拖入文件的路径，请改用「添加文件」按钮', 'error')
        return
      }
      if (view === 'organize') {
        notify('页面整理界面不接收拖放；如需继续合并，请先回到「创建 / 合并」', 'info')
        return
      }
      try {
        const infos = await api.inspectPaths(paths)
        if (infos.length === 0) {
          notify('没有可用的文件', 'error')
          return
        }
        if (infos.length === 1 && infos[0].kind === 'pdf' && !infos[0].problem) {
          await openPdf(infos[0].path)
          return
        }
        if (infos.some((file) => !file.problem)) setMergeSeed('merge')
        setIncoming(infos)
        setView('merge')
      } catch (err) {
        notify(`处理拖入文件失败：${errorMessage(err)}`, 'error')
      }
    }
    window.addEventListener('dragover', handleDragOver)
    window.addEventListener('drop', handleDrop)
    return () => {
      window.removeEventListener('dragover', handleDragOver)
      window.removeEventListener('drop', handleDrop)
    }
  }, [view, openPdf, notify])

  // Ctrl/Cmd+O 打开 PDF
  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'o') {
        event.preventDefault()
        void openPdfDialog()
      }
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [openPdfDialog])

  if (!hasDesktopApi()) {
    return (
      <div className="boot-error">
        <h1>JustskrPDF 需要在桌面应用中运行</h1>
        <p>当前页面没有拿到 Electron 的桌面接口。请使用 <code>npm run dev</code> 或 <code>npm start</code> 启动应用。</p>
      </div>
    )
  }

  return (
    <div className="app">
      <TopBar
        view={view}
        hasDoc={Boolean(doc)}
        docName={doc?.name}
        dirty={dirty}
        capabilities={capabilities}
        onNavigate={(next) => {
          if (next === 'organize' && !doc) return
          setView(next)
        }}
        onOpenPdf={() => void openPdfDialog()}
      />

      <main className="app-main">
        <div className={`view-layer home-layer${view !== 'home' ? ' is-hidden' : ''}`}>
          <HomeView
            capabilities={capabilities}
            hasDoc={Boolean(doc)}
            onCreate={() => void startMerge('create')}
            onMerge={() => void startMerge('merge')}
            onOpen={() => void openPdfDialog()}
            onOrganize={() => {
              if (doc) setView('organize')
            }}
            onOpenPath={(path) => openPdf(path)}
          />
        </div>

        <div className={`view-layer flush${view !== 'merge' ? ' is-hidden' : ''}`}>
          <MergeView
            mode={mergeSeed}
            incoming={incoming}
            onIncomingConsumed={() => setIncoming(null)}
            onOpenPdf={(path) => void openPdf(path)}
            capabilities={capabilities}
            notify={notify}
          />
        </div>

        {doc ? (
          <div className={`view-layer flush${view !== 'organize' ? ' is-hidden' : ''}`}>
            <OrganizeView
              doc={doc}
              dirty={dirty}
              canUndo={historyLen > 0}
              canRedo={futureLen > 0}
              onPagesChange={applyPages}
              onUndo={undo}
              onRedo={redo}
              onSaved={() => setDirty(false)}
              onOpenPdf={() => void openPdfDialog()}
              onClose={() => setView('home')}
              notify={notify}
            />
          </div>
        ) : null}
      </main>

      {loading ? (
        <div className="loading-mask">
          <div className="loading-card">
            <span className="spinner big" />
            <div>
              <p className="loading-title">正在打开 {loading.name}</p>
              <div className="progress-bar">
                <span style={{ width: `${Math.max(6, loading.percent)}%` }} />
              </div>
              <p className="muted small">大文件解析需要一点时间，请稍候…</p>
            </div>
          </div>
        </div>
      ) : null}

      <div className="toasts">
        {toasts.map((toast) => (
          <div key={toast.id} className={`toast toast-${toast.kind}`}>
            <span className="toast-icon">
              <Icon
                name={toast.kind === 'error' ? 'alert' : toast.kind === 'success' ? 'check' : 'info'}
                size={15}
              />
            </span>
            <span className="toast-message">{toast.message}</span>
            {toast.action ? (
              <button
                className="toast-action"
                onClick={() => {
                  toast.action?.onClick()
                  setToasts((list) => list.filter((item) => item.id !== toast.id))
                }}
              >
                {toast.action.label}
              </button>
            ) : null}
            <button
              className="toast-close"
              onClick={() => setToasts((list) => list.filter((item) => item.id !== toast.id))}
              title="关闭提示"
            >
              <Icon name="close" size={13} />
            </button>
          </div>
        ))}
      </div>
    </div>
  )
}
