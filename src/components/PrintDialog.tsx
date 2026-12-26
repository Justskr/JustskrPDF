import { useMemo, useState } from 'react'
import type { PrintPageImage } from '@shared/types'
import { MAX_PRINT_PAGES, PRINT_BYTES_BUDGET } from '@shared/types'
import { parsePageRanges } from '@shared/pageRange'
import { api, cn, errorMessage } from '../lib/api'
import { openPdfDocument, renderPageToImage } from '../lib/pdf'
import type { PageItem } from '../types'
import { Modal } from './Modal'

type Phase = 'setup' | 'preparing' | 'preview' | 'sending' | 'done'

interface Props {
  sourcePath: string
  docName: string
  totalPages: number
  currentPage: number
  pages: PageItem[]
  onClose: () => void
}

function ptToMm(pt: number): number {
  return Math.round((pt / 72) * 25.4)
}

export function PrintDialog({ sourcePath, docName, totalPages, currentPage, pages, onClose }: Props) {
  const [mode, setMode] = useState<'all' | 'current' | 'custom'>('all')
  const [custom, setCustom] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [phase, setPhase] = useState<Phase>('setup')
  const [percent, setPercent] = useState(0)
  const [images, setImages] = useState<PrintPageImage[]>([])
  const [message, setMessage] = useState('')

  const range = useMemo(() => {
    if (mode === 'all') return { ok: true as const, pages: Array.from({ length: totalPages }, (_, i) => i + 1) }
    if (mode === 'current') {
      return { ok: true as const, pages: [Math.min(Math.max(1, currentPage), Math.max(1, totalPages))] }
    }
    return parsePageRanges(custom, totalPages)
  }, [mode, custom, totalPages, currentPage])

  const pageNumbers = range.ok ? range.pages : []

  const prepare = async () => {
    if (!range.ok) {
      setError(range.error)
      return
    }
    if (pageNumbers.length > MAX_PRINT_PAGES) {
      setError(`单次最多打印 ${MAX_PRINT_PAGES} 页（当前选择 ${pageNumbers.length} 页），请分批打印。`)
      return
    }
    setError(null)
    setPhase('preparing')
    setPercent(0)
    setImages([])
    try {
      // 只把选中的页面送进临时 PDF，避免打印 1 页也要先重建整本文档
      const specs = pageNumbers
        .map((pageNumber) => pages[pageNumber - 1])
        .filter((page): page is PageItem => Boolean(page))
        .map((page) => ({ sourceIndex: page.sourceIndex, rotation: page.rotation }))
      const temp = await api.buildTempPdf({ sourcePath, pages: specs })
      if (!temp.ok) {
        setError(temp.error)
        setPhase('setup')
        return
      }
      const buffer = await api.readFile(temp.path)
      const proxy = await openPdfDocument(new Uint8Array(buffer))
      try {
        const output: PrintPageImage[] = []
        let bytes = 0
        for (let i = 0; i < pageNumbers.length; i++) {
          const image = await renderPageToImage(proxy, i, 0, 2)
          bytes += image.dataUrl.length
          if (bytes > PRINT_BYTES_BUDGET) {
            throw new Error(
              `所选页面生成的打印图像已超过 ${Math.round(PRINT_BYTES_BUDGET / 1024 / 1024)} MB，请减少页数后分批打印`
            )
          }
          output.push(image)
          setPercent(Math.round(((i + 1) / pageNumbers.length) * 100))
        }
        setImages(output)
        setPhase('preview')
      } finally {
        void proxy.destroy()
      }
    } catch (err) {
      setError(`准备打印失败：${errorMessage(err)}`)
      setPhase('setup')
    }
  }

  const startPrint = async () => {
    if (images.length === 0) return
    setPhase('sending')
    setError(null)
    try {
      const result = await api.printPages({ jobName: docName, pages: images })
      if (result.ok) {
        setPhase('done')
        setMessage('打印任务已提交，可在打印预览窗口中确认或取消。')
      } else if (result.canceled) {
        setPhase('preview')
        setError('打印已取消（系统打印对话框被关闭）。')
      } else {
        setPhase('preview')
        setError(result.error)
      }
    } catch (err) {
      setPhase('preview')
      setError(`打印失败：${errorMessage(err)}`)
    }
  }

  const busy = phase === 'preparing' || phase === 'sending'

  return (
    <Modal
      title="打印 PDF"
      subtitle={`${docName} · 共 ${totalPages} 页`}
      onClose={onClose}
      width={880}
      dismissible={!busy}
      footer={
        <>
          <button className="btn ghost" onClick={onClose} disabled={busy}>
            {phase === 'done' ? '关闭' : '取消'}
          </button>
          {phase === 'setup' || phase === 'preparing' ? (
            <button className="btn btn-primary" onClick={prepare} disabled={busy || !range.ok}>
              {phase === 'preparing' ? `准备预览 ${percent}%` : '生成打印预览'}
            </button>
          ) : null}
          {phase === 'preview' ? (
            <button className="btn btn-primary" onClick={startPrint}>
              打开系统打印对话框
            </button>
          ) : null}
          {phase === 'sending' ? (
            <button className="btn btn-primary" disabled>
              正在发送…
            </button>
          ) : null}
          {phase === 'done' ? (
            <button className="btn btn-primary" onClick={startPrint}>
              再打印一次
            </button>
          ) : null}
        </>
      }
    >
      {phase === 'setup' || phase === 'preparing' ? (
        <div className="print-setup">
          <div className="field">
            <span className="field-label">打印范围</span>
            <label className={cn('radio-row', mode === 'all' && 'is-active')}>
              <input type="radio" name="range" checked={mode === 'all'} onChange={() => setMode('all')} />
              <span>全部页面</span>
              <span className="muted small">{totalPages} 页</span>
            </label>
            <label className={cn('radio-row', mode === 'current' && 'is-active')}>
              <input type="radio" name="range" checked={mode === 'current'} onChange={() => setMode('current')} />
              <span>当前页</span>
              <span className="muted small">第 {currentPage} 页</span>
            </label>
            <label className={cn('radio-row', mode === 'custom' && 'is-active')}>
              <input type="radio" name="range" checked={mode === 'custom'} onChange={() => setMode('custom')} />
              <span>自定义页码范围</span>
            </label>
            <input
              className={cn('input', mode !== 'custom' && 'is-disabled')}
              placeholder="例如 1-3,5"
              value={custom}
              onChange={(event) => setCustom(event.target.value)}
              disabled={mode !== 'custom'}
            />
            {mode === 'custom' && custom.trim() && !range.ok ? (
              <p className="field-error">{range.error}</p>
            ) : null}
            {mode === 'custom' && range.ok ? (
              <p className="hint">将打印 {range.pages.length} 页：{range.pages.slice(0, 12).join(', ')}{range.pages.length > 12 ? ' …' : ''}</p>
            ) : null}
          </div>

          <div className="print-note">
            <b>关于打印设置</b>
            <p>
              点“生成打印预览”后会按所选页面生成预览图；确认后打开 Windows 系统打印对话框，
              打印机、纸张、双面、份数等选项由系统提供，只显示本机真实支持的能力。
            </p>
          </div>

          {phase === 'preparing' ? (
            <div className="progress-block">
              <div className="progress-bar">
                <span style={{ width: `${Math.max(4, percent)}%` }} />
              </div>
              <p className="muted small">正在渲染页面 {percent}%</p>
            </div>
          ) : null}

          {error ? (
            <div className="alert alert-error">
              <b>无法继续</b>
              <p>{error}</p>
            </div>
          ) : null}
        </div>
      ) : null}

      {phase === 'preview' || phase === 'sending' || phase === 'done' ? (
        <div className="print-preview">
          <div className="print-preview-head">
            <span>
              预览 · 共 <b>{images.length}</b> 页（{pageNumbers.slice(0, 10).join(', ')}
              {pageNumbers.length > 10 ? ' …' : ''}）
            </span>
            <button className="btn ghost small-btn" onClick={() => setPhase('setup')} disabled={busy}>
              返回设置
            </button>
          </div>
          <div className="print-preview-grid">
            {images.map((image, index) => (
              <figure className="print-preview-page" key={`${pageNumbers[index]}-${index}`}>
                <img src={image.dataUrl} alt={`第 ${pageNumbers[index]} 页预览`} />
                <figcaption>
                  第 {pageNumbers[index]} 页 · {ptToMm(image.widthPt)} × {ptToMm(image.heightPt)} mm
                </figcaption>
              </figure>
            ))}
          </div>
          {error ? (
            <div className="alert alert-error">
              <b>打印未完成</b>
              <p>{error}</p>
            </div>
          ) : null}
          {phase === 'done' ? (
            <div className="alert alert-success">
              <b>已提交打印</b>
              <p>{message}</p>
            </div>
          ) : null}
          {phase === 'sending' ? (
            <div className="progress-block">
              <div className="progress-bar indeterminate">
                <span />
              </div>
              <p className="muted small">已打开打印预览窗口，请在系统对话框中选择打印机…</p>
            </div>
          ) : null}
        </div>
      ) : null}
    </Modal>
  )
}
