import { useEffect, useRef, useState } from 'react'
import type { Capabilities, MergeOptions, PickedFile } from '@shared/types'
import { KIND_LABEL } from '@shared/fileTypes'
import type { InputKind } from '@shared/fileTypes'
import { moveItem } from '@shared/pageOps'
import { api, cn, errorMessage, fileNameOf, formatBytes, newId, stemOf } from '../lib/api'
import type { ToastAction, ToastKind } from '../types'
import { Icon } from './Icons'

type Status = 'pending' | 'working' | 'done' | 'error'

interface MergeItem {
  id: string
  path: string
  name: string
  ext: string
  kind: InputKind | null
  size: number
  status: Status
  message?: string
  problem?: string
}

interface Props {
  mode: 'create' | 'merge'
  incoming: PickedFile[] | null
  onIncomingConsumed: () => void
  onOpenPdf: (path: string) => void
  capabilities: Capabilities | null
  notify: (message: string, kind?: ToastKind, action?: ToastAction) => void
}

function toItem(file: PickedFile): MergeItem {
  return {
    id: newId(),
    path: file.path,
    name: file.name,
    ext: file.ext,
    kind: file.kind,
    size: file.size,
    status: file.problem ? 'error' : 'pending',
    problem: file.problem,
    message: file.problem
  }
}

const STATUS_TEXT: Record<Status, string> = {
  pending: '待处理',
  working: '处理中',
  done: '已完成',
  error: '有问题'
}

export function MergeView({ mode, incoming, onIncomingConsumed, onOpenPdf, capabilities, notify }: Props) {
  const [items, setItems] = useState<MergeItem[]>([])
  const [options, setOptions] = useState<MergeOptions>(() =>
    mode === 'create'
      ? { paper: 'a4', orientation: 'auto', marginMm: 10 }
      : { paper: 'original', orientation: 'auto', marginMm: 0 }
  )
  const [running, setRunning] = useState(false)
  const [progress, setProgress] = useState<{ percent: number; message: string }>({ percent: 0, message: '' })
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<{ path: string; pageCount: number; warnings: string[] } | null>(null)
  const [dragIndex, setDragIndex] = useState<number | null>(null)
  const [overIndex, setOverIndex] = useState<number | null>(null)
  const runIdsRef = useRef<string[]>([])

  const addFiles = (files: PickedFile[]) => {
    if (!files.length) return
    setResult(null)
    setError(null)
    setItems((list) => [...list, ...files.map(toItem)])
  }

  useEffect(() => {
    if (incoming && incoming.length > 0) {
      addFiles(incoming)
      onIncomingConsumed()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [incoming])

  useEffect(() => {
    const off = api.onProgress((report) => {
      if (report.task !== 'merge') return
      setProgress({ percent: report.percent, message: report.message })
      if (typeof report.index === 'number') {
        const targetId = runIdsRef.current[report.index]
        if (targetId) {
          setItems((list) =>
            list.map((item) =>
              item.id === targetId && item.status !== 'error'
                ? { ...item, status: 'working', message: report.message }
                : item
            )
          )
        }
      }
    })
    return off
  }, [])

  const pickFiles = async () => {
    try {
      const files = await api.pickInputFiles()
      addFiles(files)
    } catch (err) {
      notify(`打开文件选择器失败：${errorMessage(err)}`, 'error')
    }
  }

  const removeAt = (index: number) => {
    setItems((list) => list.filter((_, i) => i !== index))
  }

  const clearAll = () => {
    setItems([])
    setResult(null)
    setError(null)
    setProgress({ percent: 0, message: '' })
  }

  const handleDropAt = (dropIndex: number) => {
    if (dragIndex === null) return
    setItems((list) => moveItem(list, dragIndex, dropIndex))
    setDragIndex(null)
    setOverIndex(null)
  }

  const blocked = items.filter((item) => item.problem)
  const usable = items.filter((item) => !item.problem)
  const totalBytes = items.reduce((sum, item) => sum + item.size, 0)

  const runMerge = async () => {
    setError(null)
    if (items.length === 0) {
      setError('请先添加要合并的文件')
      return
    }
    if (blocked.length > 0) {
      setError(`列表中有 ${blocked.length} 个文件不可用，请先移除它们（${blocked[0].name} 等）`)
      return
    }
    if (usable.length === 0) {
      setError('没有可处理的文件')
      return
    }
    const defaultName = `${stemOf(usable[0].path)}-合并.pdf`
    let outputPath: string | null = null
    try {
      outputPath = await api.pickOutputPdf(defaultName)
    } catch (err) {
      notify(`无法打开保存对话框：${errorMessage(err)}`, 'error')
      return
    }
    if (!outputPath) return

    setRunning(true)
    setResult(null)
    setProgress({ percent: 0, message: '准备开始' })
    runIdsRef.current = items.map((item) => item.id)
    setItems((list) => list.map((item) => ({ ...item, status: 'pending', message: undefined })))

    try {
      const response = await api.mergePdfs({
        files: usable.map((item) => ({ path: item.path, kind: item.kind as InputKind })),
        outputPath,
        options
      })
      if (response.ok) {
        setItems((list) => list.map((item) => ({ ...item, status: 'done', message: undefined })))
        setProgress({ percent: 100, message: '合并完成' })
        setResult({ path: response.outputPath, pageCount: response.pageCount, warnings: response.warnings })
        notify(`已生成 ${fileNameOf(response.outputPath)}（${response.pageCount} 页）`, 'success', {
          label: '打开所在文件夹',
          onClick: () => void api.showItemInFolder(response.outputPath)
        })
      } else {
        setError(response.error)
        setProgress({ percent: 0, message: '' })
        setItems((list) =>
          list.map((item) => (item.status === 'working' ? { ...item, status: 'error', message: '处理失败' } : item))
        )
        notify(response.error, 'error')
      }
    } catch (err) {
      const message = `合并失败：${errorMessage(err)}`
      setError(message)
      notify(message, 'error')
    } finally {
      setRunning(false)
    }
  }

  return (
    <div className="merge-layout">
      <section className="panel merge-main">
        <div className="panel-head">
          <div>
            <span className="kicker">01 · 文件清单</span>
            <h2>{mode === 'create' ? '创建 PDF' : '合并文件'}</h2>
            <p className="muted">按列表顺序合并；拖动行可调整顺序，也可以点箭头微调。</p>
          </div>
          <div className="head-actions">
            <button className="btn btn-primary" onClick={pickFiles} disabled={running}>
              <Icon name="upload" size={16} />
              添加文件
            </button>
            <button className="btn ghost" onClick={clearAll} disabled={running || items.length === 0}>
              <Icon name="trash" size={15} />
              清空
            </button>
          </div>
        </div>

        {items.length === 0 ? (
          <div
            className="dropzone"
            onClick={pickFiles}
            role="button"
            tabIndex={0}
            aria-label="选择要合并或转换的文件"
            onKeyDown={(event) => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault()
                void pickFiles()
              }
            }}
          >
            <div className="dropzone-visual"><Icon name="upload" size={28} /></div>
            <p className="dropzone-title">把 PDF、图片或 Office 文档拖到这里</p>
            <p className="muted">也可以点击此区域选择文件；支持一次选多个，允许重复添加同一个文件。</p>
            <div className="format-chips">
              <span className="chip">PDF</span>
              <span className="chip">PNG</span>
              <span className="chip">JPG</span>
              <span className="chip">DOCX</span>
              <span className="chip">XLSX</span>
              <span className="chip">PPTX</span>
            </div>
          </div>
        ) : (
          <ul className="file-list">
            {items.map((item, index) => (
              <li
                key={item.id}
                className={cn(
                  'file-row',
                  dragIndex === index && 'is-dragging',
                  overIndex === index && dragIndex !== index && 'is-drop-target',
                  item.problem && 'is-invalid'
                )}
                draggable={!running}
                onDragStart={(event) => {
                  event.dataTransfer.effectAllowed = 'move'
                  event.dataTransfer.setData('text/plain', String(index))
                  setDragIndex(index)
                }}
                onDragOver={(event) => {
                  event.preventDefault()
                  setOverIndex(index)
                }}
                onDragLeave={() => setOverIndex((current) => (current === index ? null : current))}
                onDrop={(event) => {
                  event.preventDefault()
                  handleDropAt(index)
                }}
                onDragEnd={() => {
                  setDragIndex(null)
                  setOverIndex(null)
                }}
              >
                <span className="drag-handle" title="拖动排序"><Icon name="grip" size={16} /></span>
                <span className={cn('file-badge', item.kind ?? 'unknown')}>{(item.ext || '?').toUpperCase()}</span>
                <div className="file-meta">
                  <div className="file-name" title={item.path}>
                    {item.name}
                  </div>
                  <div className={cn('file-sub', item.problem && 'is-error')}>
                    {item.problem ?? `${item.kind ? KIND_LABEL[item.kind] : '未知类型'} · ${formatBytes(item.size)}`}
                    {!item.problem && item.message && item.status === 'working' ? ` · ${item.message}` : ''}
                  </div>
                </div>
                <span className={cn('status', `status-${item.status}`)}>
                  {item.status === 'working' ? <span className="spinner" /> : null}
                  {STATUS_TEXT[item.status]}
                </span>
                <div className="row-actions">
                  <button
                    className="icon-btn"
                    title="上移"
                    onClick={() => setItems((list) => moveItem(list, index, index - 1))}
                    disabled={running || index === 0}
                  >
                    <Icon name="arrowUp" size={15} />
                  </button>
                  <button
                    className="icon-btn"
                    title="下移"
                    onClick={() => setItems((list) => moveItem(list, index, index + 1))}
                    disabled={running || index === items.length - 1}
                  >
                    <Icon name="arrowDown" size={15} />
                  </button>
                  <button
                    className="icon-btn danger"
                    title="移除"
                    onClick={() => removeAt(index)}
                    disabled={running}
                  >
                    <Icon name="close" size={15} />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <aside className="merge-side">
        <div className="panel">
          <span className="kicker">02 · 输出</span>
          <h3>输出设置</h3>
          <div className="field">
            <span className="field-label">输出纸张</span>
            <div className="segmented">
              <button
                className={cn(options.paper === 'original' && 'is-active')}
                onClick={() => setOptions({ ...options, paper: 'original' })}
              >
                原尺寸
              </button>
              <button
                className={cn(options.paper === 'a4' && 'is-active')}
                onClick={() => setOptions({ ...options, paper: 'a4' })}
              >
                统一 A4
              </button>
            </div>
            <p className="hint">
              {options.paper === 'a4'
                ? 'PDF、图片、Word / Excel / PPT 全部等比缩放到 A4 纸面并居中，合并后每页尺寸一致，适合打印与装订。'
                : '每个文件保留原始页面尺寸；混合 PDF、Excel、PPT 时页面大小会不一致。'}
            </p>
          </div>

          <div className="field">
            <span className="field-label">纸张方向（统一 A4 时）</span>
            <select
              className="select"
              value={options.orientation}
              onChange={(event) =>
                setOptions({ ...options, orientation: event.target.value as MergeOptions['orientation'] })
              }
              disabled={options.paper !== 'a4'}
            >
              <option value="auto">跟随第一页</option>
              <option value="portrait">纵向</option>
              <option value="landscape">横向</option>
            </select>
            {options.paper === 'a4' ? (
              <p className="hint">「跟随第一页」以第一个文件的页面方向为准；含横向 Excel 表格时建议手动选「横向」。</p>
            ) : null}
          </div>

          <div className="field">
            <span className="field-label">页边距（毫米）</span>
            <div className="range-row">
              <input
                type="range"
                min={0}
                max={30}
                step={1}
                value={options.marginMm}
                onChange={(event) => setOptions({ ...options, marginMm: Number(event.target.value) })}
                disabled={options.paper !== 'a4'}
              />
              <span className="range-value">{options.marginMm} mm</span>
            </div>
          </div>

          <div className="stat-row">
            <span>输出纸张</span>
            <b>
              {options.paper === 'a4'
                ? `A4 ${options.orientation === 'landscape' ? '横向' : options.orientation === 'portrait' ? '纵向' : '跟随首页'}`
                : '保留原尺寸'}
            </b>
          </div>
          <div className="stat-row">
            <span>文件</span>
            <b>{items.length} 个</b>
          </div>
          <div className="stat-row">
            <span>合计大小</span>
            <b>{formatBytes(totalBytes)}</b>
          </div>
          <div className="stat-row">
            <span>Office 转换</span>
            <b>{!capabilities ? '检测中…' : capabilities.libreOffice.available ? 'LibreOffice' : '内置近似转换'}</b>
          </div>
          {items.some((item) => item.kind === 'office') ? (
            <p className="muted small">Office 转换可能改变原有版式；内置转换仅作近似提取，尤其是 PPTX 可能丢失内容。建议安装 LibreOffice 并检查生成结果。选择「统一 A4」时，转换后的页面会与其他来源一起缩放到 A4。</p>
          ) : null}

          <button className="btn btn-primary btn-block" onClick={runMerge} disabled={running || items.length === 0}>
            {running ? (
              <>
                <span className="spinner" />
                正在合并…
              </>
            ) : (
              <>
                <Icon name="filePlus" size={16} />
                {mode === 'create' ? '生成 PDF' : '合并 PDF'}
              </>
            )}
          </button>

          {running || progress.message ? (
            <div className="progress-block">
              <div className="progress-bar">
                <span style={{ width: `${Math.max(4, progress.percent)}%` }} />
              </div>
              <p className="muted small">{progress.message || '准备中…'}</p>
            </div>
          ) : null}

          {error ? (
            <div className="alert alert-error">
              <b>未能完成</b>
              <p>{error}</p>
            </div>
          ) : null}
        </div>

        {result ? (
          <div className="panel panel-success">
            <span className="kicker">03 · 完成</span>
            <h3 className="result-title"><Icon name="check" size={15} /> 已生成 PDF</h3>
            <p className="result-name" title={result.path}>{fileNameOf(result.path)}</p>
            <p className="muted small">{result.pageCount} 页 · {result.path}</p>
            {result.warnings.length > 0 ? (
              <div className="alert alert-warn">
                <b>转换提示</b>
                <ul>
                  {result.warnings.map((warning) => (
                    <li key={warning}>{warning}</li>
                  ))}
                </ul>
              </div>
            ) : null}
            <div className="result-actions">
              <button
                className="btn btn-primary"
                onClick={() => onOpenPdf(result.path)}
              >
                <Icon name="fitPage" size={15} />
                继续整理
              </button>
              <button className="btn" onClick={() => void api.openPath(result.path)}>
                <Icon name="external" size={15} />
                打开 PDF
              </button>
              <button className="btn ghost" onClick={() => void api.showItemInFolder(result.path)}>
                <Icon name="folder" size={15} />
                所在文件夹
              </button>
            </div>
          </div>
        ) : null}
      </aside>
    </div>
  )
}
