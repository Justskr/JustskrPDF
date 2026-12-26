import { useEffect, useMemo, useRef, useState } from 'react'
import { duplicateItem, moveItem, removeItem, removeItems, rotateItem, rotateItems } from '@shared/pageOps'
import { Icon } from './Icons'
import { api, cn, errorMessage, fileNameOf, stemOf } from '../lib/api'
import { getPageSize, getThumbnail, renderPageToCanvas } from '../lib/pdf'
import type { PDFDocumentProxy } from '../lib/pdf'
import type { LoadedDoc, PageItem, ToastAction, ToastKind } from '../types'
import { PrintDialog } from './PrintDialog'

const PX_PER_PT = 96 / 72

interface Props {
  doc: LoadedDoc
  dirty: boolean
  canUndo: boolean
  canRedo: boolean
  onPagesChange: (updater: (pages: PageItem[]) => PageItem[]) => void
  onUndo: () => void
  onRedo: () => void
  onSaved: () => void
  onOpenPdf: () => void
  onClose: () => void
  notify: (message: string, kind?: ToastKind, action?: ToastAction) => void
}

interface ThumbProps {
  doc: PDFDocumentProxy
  page: PageItem
  index: number
  active: boolean
  selected: boolean
  dragging: boolean
  dropTarget: boolean
  onActivate: () => void
  onToggleSelect: () => void
  onRotate: () => void
  onDuplicate: () => void
  onDelete: () => void
  onDragStart: () => void
  onDragOver: () => void
  onDrop: () => void
  onDragEnd: () => void
}

function Thumb({
  doc,
  page,
  index,
  active,
  selected,
  dragging,
  dropTarget,
  onActivate,
  onToggleSelect,
  onRotate,
  onDuplicate,
  onDelete,
  onDragStart,
  onDragOver,
  onDrop,
  onDragEnd
}: ThumbProps) {
  const [src, setSrc] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)
  const nodeRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let alive = true
    setFailed(false)
    getThumbnail(doc, page.sourceIndex, page.rotation, 168)
      .then((url) => {
        if (alive) setSrc(url)
      })
      .catch(() => {
        if (alive) setFailed(true)
      })
    return () => {
      alive = false
    }
  }, [doc, page.sourceIndex, page.rotation])

  useEffect(() => {
    if (active) nodeRef.current?.scrollIntoView({ block: 'nearest' })
  }, [active])

  return (
    <div
      ref={nodeRef}
      className={cn('thumb', active && 'is-active', selected && 'is-selected', dragging && 'is-dragging', dropTarget && 'is-drop-target')}
      onClick={onActivate}
      draggable
      onDragStart={(event) => {
        event.dataTransfer.effectAllowed = 'move'
        event.dataTransfer.setData('text/plain', String(index))
        onDragStart()
      }}
      onDragOver={(event) => {
        event.preventDefault()
        onDragOver()
      }}
      onDrop={(event) => {
        event.preventDefault()
        onDrop()
      }}
      onDragEnd={onDragEnd}
      role="button"
      tabIndex={0}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') onActivate()
      }}
    >
      <div className="thumb-canvas">
        {src ? <img src={src} alt={`第 ${index + 1} 页`} draggable={false} /> : <div className="thumb-skeleton">{failed ? '无法预览' : ''}</div>}
        <span className="thumb-index">{index + 1}</span>
        <input
          className="thumb-check"
          type="checkbox"
          checked={selected}
          onChange={onToggleSelect}
          onClick={(event) => event.stopPropagation()}
          title="勾选后可提取"
        />
        <div className="thumb-tools">
          <button title="旋转 90°" onClick={(event) => { event.stopPropagation(); onRotate() }}><Icon name="rotate" size={13} /></button>
          <button title="复制此页" onClick={(event) => { event.stopPropagation(); onDuplicate() }}><Icon name="copy" size={13} /></button>
          <button title="删除此页" onClick={(event) => { event.stopPropagation(); onDelete() }}><Icon name="close" size={13} /></button>
        </div>
      </div>
      <div className="thumb-label">
        <span>第 {index + 1} 页</span>
        {page.rotation % 360 !== 0 ? <span className="thumb-rot">{page.rotation % 360}°</span> : null}
      </div>
    </div>
  )
}

function PageCanvas({
  doc,
  sourceIndex,
  rotation,
  scale
}: {
  doc: PDFDocumentProxy
  sourceIndex: number
  rotation: number
  scale: number
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let alive = true
    const canvas = canvasRef.current
    if (!canvas) return
    setLoading(true)
    renderPageToCanvas(doc, sourceIndex, rotation, scale, canvas)
      .then(() => {
        if (!alive) return
        setError(null)
        setLoading(false)
      })
      .catch((err) => {
        if (!alive) return
        setError(errorMessage(err))
        setLoading(false)
      })
    return () => {
      alive = false
    }
  }, [doc, sourceIndex, rotation, scale])

  return (
    <div className="page-stage">
      <canvas ref={canvasRef} className="page-canvas" />
      {loading ? <div className="page-loading"><span className="spinner" />正在渲染页面…</div> : null}
      {error ? <div className="page-error">页面渲染失败：{error}</div> : null}
    </div>
  )
}

export function OrganizeView({
  doc,
  dirty,
  canUndo,
  canRedo,
  onPagesChange,
  onUndo,
  onRedo,
  onSaved,
  onOpenPdf,
  onClose,
  notify
}: Props) {
  const pages = doc.pages
  const [currentIndex, setCurrentIndex] = useState(0)
  const [zoomMode, setZoomMode] = useState<'fit-page' | 'fit-width' | 'custom'>('fit-page')
  const [zoom, setZoom] = useState(100)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [saving, setSaving] = useState(false)
  const [printOpen, setPrintOpen] = useState(false)
  const [dragIndex, setDragIndex] = useState<number | null>(null)
  const [overIndex, setOverIndex] = useState<number | null>(null)
  const [pageInput, setPageInput] = useState('1')
  const [pageSize, setPageSize] = useState<{ width: number; height: number } | null>(null)
  const [viewport, setViewport] = useState({ w: 0, h: 0 })
  const viewportRef = useRef<HTMLDivElement>(null)

  const safeIndex = Math.min(Math.max(0, currentIndex), Math.max(0, pages.length - 1))
  const current = pages[safeIndex]

  useEffect(() => {
    const element = viewportRef.current
    if (!element) return
    const observer = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect
      if (rect) setViewport({ w: rect.width, h: rect.height })
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    setPageInput(String(safeIndex + 1))
  }, [safeIndex])

  // 页面被删除后，勾选集里可能残留已不存在的 id；及时清掉，避免“提取所选（1）”却提示没选页面
  useEffect(() => {
    setSelected((previous) => {
      const alive = new Set(pages.map((page) => page.id))
      const next = new Set([...previous].filter((id) => alive.has(id)))
      return next.size === previous.size ? previous : next
    })
  }, [pages])

  useEffect(() => {
    let alive = true
    if (!current) {
      setPageSize(null)
      return
    }
    getPageSize(doc.doc, current.sourceIndex, current.rotation)
      .then((size) => {
        if (alive) setPageSize(size)
      })
      .catch(() => {
        if (alive) setPageSize(null)
      })
    return () => {
      alive = false
    }
  }, [doc.doc, current?.sourceIndex, current?.rotation])

  const scale = useMemo(() => {
    if (!pageSize) return PX_PER_PT
    if (zoomMode === 'fit-page' || zoomMode === 'fit-width') {
      const availW = Math.max(160, viewport.w - 64)
      const availH = Math.max(160, viewport.h - 64)
      const byWidth = availW / pageSize.width
      const byHeight = availH / pageSize.height
      return zoomMode === 'fit-width' ? byWidth : Math.min(byWidth, byHeight)
    }
    return (zoom / 100) * PX_PER_PT
  }, [pageSize, zoomMode, zoom, viewport])

  const displayPercent = Math.round((scale / PX_PER_PT) * 100)

  const goTo = (index: number) => {
    if (pages.length === 0) return
    setCurrentIndex(Math.min(Math.max(0, index), pages.length - 1))
  }

  const commitPageInput = () => {
    const value = Number(pageInput)
    if (Number.isInteger(value) && value >= 1 && value <= pages.length) setCurrentIndex(value - 1)
    else setPageInput(String(safeIndex + 1))
  }

  const changeZoom = (nextPercent: number) => {
    setZoomMode('custom')
    setZoom(Math.min(400, Math.max(25, Math.round(nextPercent))))
  }

  const rotate = () => {
    if (!current) return
    onPagesChange((list) => rotateItem(list, safeIndex, 90))
  }

  const duplicatePage = () => {
    if (!current) return
    onPagesChange((list) => duplicateItem(list, safeIndex))
    notify(`已复制第 ${safeIndex + 1} 页`, 'info')
  }

  const removePage = () => {
    if (!current) return
    if (pages.length <= 1) {
      notify('至少要保留 1 页，无法删除最后一页', 'error')
      return
    }
    onPagesChange((list) => removeItem(list, safeIndex))
    notify(`已删除第 ${safeIndex + 1} 页，可用 Ctrl+Z 撤销`, 'info')
  }

  const toggleSelect = (id: string) => {
    setSelected((previous) => {
      const next = new Set(previous)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const toggleSelectAll = () => {
    setSelected((previous) => (previous.size === pages.length ? new Set() : new Set(pages.map((page) => page.id))))
  }

  const selectedIndices = () =>
    pages.reduce<number[]>((list, page, index) => {
      if (selected.has(page.id)) list.push(index)
      return list
    }, [])

  const rotateSelected = () => {
    const indices = selectedIndices()
    if (indices.length === 0) return
    onPagesChange((list) => rotateItems(list, indices, 90))
    notify(`已旋转所选的 ${indices.length} 页`, 'info')
  }

  const deleteSelected = () => {
    const indices = selectedIndices()
    if (indices.length === 0) return
    if (indices.length >= pages.length) {
      notify('至少要保留 1 页，无法删除全部页面', 'error')
      return
    }
    onPagesChange((list) => removeItems(list, indices))
    setSelected(new Set())
    notify(`已删除所选的 ${indices.length} 页，可用 Ctrl+Z 撤销`, 'info')
  }

  const specs = (list: PageItem[]) => list.map((page) => ({ sourceIndex: page.sourceIndex, rotation: page.rotation }))

  const saveAs = async () => {
    if (saving) return
    setSaving(true)
    try {
      const target = await api.pickOutputPdf(`${stemOf(doc.path)}-已编辑.pdf`)
      if (!target) return
      const result = await api.applyEdits({ sourcePath: doc.path, pages: specs(pages), outputPath: target })
      if (result.ok) {
        onSaved()
        notify(`已保存 ${fileNameOf(target)}（${result.pageCount} 页）`, 'success', {
          label: '打开所在文件夹',
          onClick: () => void api.showItemInFolder(target)
        })
      } else {
        notify(result.error, 'error')
      }
    } catch (err) {
      notify(`保存失败：${errorMessage(err)}`, 'error')
    } finally {
      setSaving(false)
    }
  }

  const extractSelected = async () => {
    if (saving) return
    const chosen = pages.filter((page) => selected.has(page.id))
    if (chosen.length === 0) {
      notify('请先在左侧缩略图上勾选要提取的页面', 'info')
      return
    }
    setSaving(true)
    try {
      const target = await api.pickOutputPdf(`${stemOf(doc.path)}-提取.pdf`)
      if (!target) return
      const result = await api.applyEdits({ sourcePath: doc.path, pages: specs(chosen), outputPath: target })
      if (result.ok) {
        notify(`已提取 ${result.pageCount} 页到 ${fileNameOf(target)}`, 'success', {
          label: '打开所在文件夹',
          onClick: () => void api.showItemInFolder(target)
        })
      } else {
        notify(result.error, 'error')
      }
    } catch (err) {
      notify(`提取失败：${errorMessage(err)}`, 'error')
    } finally {
      setSaving(false)
    }
  }

  const splitPages = async () => {
    if (saving) return
    try {
      const directory = await api.pickDirectory('选择拆分后单页 PDF 的保存文件夹')
      if (!directory) return
      const confirmed = window.confirm(
        `将把当前 ${pages.length} 页拆成 ${pages.length} 个单页 PDF，保存到：\n${directory}\n\n继续吗？`
      )
      if (!confirmed) return
      setSaving(true)
      const result = await api.splitPdf({
        sourcePath: doc.path,
        outputDir: directory,
        baseName: stemOf(doc.path),
        pages: specs(pages)
      })
      if (result.ok) {
        notify(`已拆分出 ${result.files.length} 个文件`, 'success', {
          label: '打开文件夹',
          onClick: () => void api.openPath(directory)
        })
      } else {
        notify(result.error, 'error')
      }
    } catch (err) {
      notify(`拆分失败：${errorMessage(err)}`, 'error')
    } finally {
      setSaving(false)
    }
  }

  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if (printOpen) return
      const target = event.target as HTMLElement | null
      const typing = target ? /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName) : false
      const mod = event.ctrlKey || event.metaKey
      if (mod && event.key.toLowerCase() === 'z') {
        event.preventDefault()
        if (event.shiftKey) onRedo()
        else onUndo()
        return
      }
      if (mod && event.key.toLowerCase() === 's') {
        event.preventDefault()
        void saveAs()
        return
      }
      if (typing) return
      if (event.key === 'Delete') {
        event.preventDefault()
        removePage()
      } else if (event.key === 'ArrowLeft' || event.key === 'PageUp') {
        event.preventDefault()
        goTo(safeIndex - 1)
      } else if (event.key === 'ArrowRight' || event.key === 'PageDown') {
        event.preventDefault()
        goTo(safeIndex + 1)
      }
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [printOpen, safeIndex, pages, saving, selected])

  const handleThumbDrop = (dropIndex: number) => {
    if (dragIndex === null) return
    if (dragIndex !== dropIndex) onPagesChange((list) => moveItem(list, dragIndex, dropIndex))
    setDragIndex(null)
    setOverIndex(null)
  }

  return (
    <div className="organize">
      <div className="doc-bar">
        <div className="doc-title">
          <span className="doc-mark"><Icon name="file" size={17} /></span>
          <span className="doc-name" title={doc.path}>{doc.name}</span>
          {dirty ? <span className="dot-dirty">未保存</span> : <span className="dot-saved">已保存</span>}
        </div>
        <div className="doc-actions">
          <button className="btn small-btn" onClick={onUndo} disabled={!canUndo} title="撤销 (Ctrl+Z)">
            <Icon name="undo" size={14} /> 撤销
          </button>
          <button className="btn small-btn" onClick={onRedo} disabled={!canRedo} title="重做 (Ctrl+Shift+Z)">
            <Icon name="redo" size={14} /> 重做
          </button>
          <span className="divider" />
          <button className="btn small-btn" onClick={saveAs} disabled={saving}>
            <Icon name="save" size={14} /> 另存为…
          </button>
          <button className="btn small-btn" onClick={extractSelected} disabled={saving || selected.size === 0}>
            <Icon name="download" size={14} />
            提取所选{selected.size > 0 ? `（${selected.size}）` : ''}
          </button>
          {selected.size > 0 ? (
            <>
              <button className="btn small-btn" onClick={rotateSelected} title="把勾选的页面旋转 90°">
                <Icon name="rotate" size={14} /> 旋转所选
              </button>
              <button
                className="btn small-btn danger-text"
                onClick={deleteSelected}
                title="删除勾选的页面"
              >
                <Icon name="trash" size={14} /> 删除所选
              </button>
            </>
          ) : null}
          <button className="btn small-btn" onClick={splitPages} disabled={saving}>
            <Icon name="split" size={14} /> 按页拆分
          </button>
          <button className="btn small-btn btn-primary" onClick={() => setPrintOpen(true)}>
            <Icon name="print" size={14} /> 打印…
          </button>
          <span className="divider" />
          <button className="btn small-btn ghost" onClick={onOpenPdf} title="打开其他 PDF">
            <Icon name="folderOpen" size={14} /> 打开
          </button>
          <button className="btn small-btn ghost" onClick={onClose} title="关闭当前文档">
            <Icon name="close" size={14} /> 关闭
          </button>
        </div>
      </div>

      <div className="organize-body">
        <aside className="thumb-rail">
          <div className="rail-head">
            <span className="rail-title">
              <Icon name="layers" size={13} /> 页面
              <span className="rail-count">{pages.length}</span>
              {selected.size > 0 ? <span className="rail-count is-accent">已选 {selected.size}</span> : null}
            </span>
            <button className="link-btn" onClick={toggleSelectAll}>
              {selected.size === pages.length && pages.length > 0 ? '取消全选' : '全选'}
            </button>
          </div>
          <div className="thumb-list" onDragLeave={() => setOverIndex(null)}>
            {pages.map((page, index) => (
              <Thumb
                key={page.id}
                doc={doc.doc}
                page={page}
                index={index}
                active={index === safeIndex}
                selected={selected.has(page.id)}
                dragging={dragIndex === index}
                dropTarget={overIndex === index && dragIndex !== null && dragIndex !== index}
                onActivate={() => goTo(index)}
                onToggleSelect={() => toggleSelect(page.id)}
                onRotate={() => onPagesChange((list) => rotateItem(list, index, 90))}
                onDuplicate={() => onPagesChange((list) => duplicateItem(list, index))}
                onDelete={() => {
                  if (pages.length <= 1) {
                    notify('至少要保留 1 页，无法删除最后一页', 'error')
                    return
                  }
                  onPagesChange((list) => removeItem(list, index))
                }}
                onDragStart={() => setDragIndex(index)}
                onDragOver={() => setOverIndex(index)}
                onDrop={() => handleThumbDrop(index)}
                onDragEnd={() => {
                  setDragIndex(null)
                  setOverIndex(null)
                }}
              />
            ))}
          </div>
          <div className="rail-foot">拖动缩略图排序 · 勾选后可批量旋转、删除或提取 · 修改需另存为新文件</div>
        </aside>

        <section className="preview">
          <div className="preview-toolbar">
            <div className="tb-group">
              <button className="btn small-btn" onClick={() => goTo(safeIndex - 1)} disabled={safeIndex === 0}>上一页</button>
              <div className="page-indicator">
                <input
                  value={pageInput}
                  onChange={(event) => setPageInput(event.target.value.replace(/[^\d]/g, ''))}
                  onBlur={commitPageInput}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') commitPageInput()
                  }}
                  aria-label="页码"
                />
                <span>/ {pages.length}</span>
              </div>
              <button className="btn small-btn" onClick={() => goTo(safeIndex + 1)} disabled={safeIndex >= pages.length - 1}>下一页</button>
            </div>

            <div className="tb-group">
              <button
                className={cn('btn small-btn', zoomMode === 'fit-page' && 'is-active')}
                onClick={() => setZoomMode('fit-page')}
              >
                <Icon name="fitPage" size={14} /> 适合页面
              </button>
              <button
                className={cn('btn small-btn', zoomMode === 'fit-width' && 'is-active')}
                onClick={() => setZoomMode('fit-width')}
              >
                <Icon name="fitWidth" size={14} /> 适合宽度
              </button>
              <button className="btn small-btn" onClick={() => changeZoom((displayPercent * 4) / 5)} title="缩小">
                <Icon name="zoomOut" size={14} />
              </button>
              <span className="zoom-value">{displayPercent}%</span>
              <button className="btn small-btn" onClick={() => changeZoom((displayPercent * 5) / 4)} title="放大">
                <Icon name="zoomIn" size={14} />
              </button>
            </div>

            <div className="tb-group">
              <button className="btn small-btn" onClick={rotate} title="旋转 90°">
                <Icon name="rotate" size={14} /> 旋转
              </button>
              <button className="btn small-btn" onClick={duplicatePage} title="复制此页">
                <Icon name="copy" size={14} /> 复制
              </button>
              <button className="btn small-btn danger-text" onClick={removePage} title="删除此页">
                <Icon name="trash" size={14} /> 删除
              </button>
            </div>
          </div>

          <div className="preview-viewport" ref={viewportRef}>
            {current ? (
              <PageCanvas doc={doc.doc} sourceIndex={current.sourceIndex} rotation={current.rotation} scale={scale} />
            ) : (
              <div className="empty-preview">没有页面</div>
            )}
          </div>

          <div className="preview-foot">
            <span>第 {safeIndex + 1} / {pages.length} 页</span>
            {pageSize ? <span>{Math.round(pageSize.width)} × {Math.round(pageSize.height)} pt</span> : null}
            <span className="muted">页面调整会写入「另存为」生成的新文件</span>
          </div>
        </section>
      </div>

      {printOpen ? (
        <PrintDialog
          sourcePath={doc.path}
          docName={doc.name}
          totalPages={pages.length}
          currentPage={safeIndex + 1}
          pages={pages}
          onClose={() => setPrintOpen(false)}
        />
      ) : null}

      {saving ? <div className="saving-mask"><span className="spinner" />正在写入 PDF…</div> : null}
    </div>
  )
}
