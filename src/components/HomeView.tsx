import { useEffect, useMemo, useState } from 'react'
import type { Capabilities } from '@shared/types'
import { Icon, type IconName } from './Icons'
import { Modal } from './Modal'
import { api, cn, formatBytes } from '../lib/api'
import {
  RECENT_EVENT,
  clearRecent,
  fileExt,
  formatRelativeTime,
  loadHomeViewMode,
  loadRecent,
  removeRecent,
  saveHomeViewMode,
  setStarred,
  type HomeViewMode,
  type RecentFile
} from '../lib/recent'

interface Props {
  capabilities: Capabilities | null
  hasDoc: boolean
  onCreate: () => void
  onMerge: () => void
  onOpen: () => void
  onOrganize: () => void
  onOpenPath: (path: string) => Promise<boolean> | void
}

type RailFilter = 'recent' | 'starred'

interface ToolEntry {
  icon: IconName
  tone: 'accent' | 'indigo' | 'teal' | 'ink'
  title: string
  desc: string
  cta: string
  onClick: () => void
  disabled?: boolean
  disabledHint?: string
}

export function HomeView({
  capabilities,
  hasDoc,
  onCreate,
  onMerge,
  onOpen,
  onOrganize,
  onOpenPath
}: Props) {
  const officeReady = capabilities?.libreOffice.available
  const [filter, setFilter] = useState<RailFilter>('recent')
  const [recents, setRecents] = useState<RecentFile[]>(() => loadRecent())
  const [mode, setMode] = useState<HomeViewMode>(() => loadHomeViewMode())
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [helpOpen, setHelpOpen] = useState(false)

  useEffect(() => {
    const refresh = () => setRecents(loadRecent())
    window.addEventListener(RECENT_EVENT, refresh)
    window.addEventListener('storage', refresh)
    return () => {
      window.removeEventListener(RECENT_EVENT, refresh)
      window.removeEventListener('storage', refresh)
    }
  }, [])

  const starredCount = useMemo(() => recents.filter((item) => item.starred).length, [recents])
  const visible = useMemo(
    () => (filter === 'starred' ? recents.filter((item) => item.starred) : recents),
    [recents, filter]
  )

  const switchMode = (next: HomeViewMode) => {
    setMode(next)
    saveHomeViewMode(next)
  }

  const toggleSelect = (path: string) => {
    setSelected((previous) => {
      const next = new Set(previous)
      if (next.has(path)) next.delete(path)
      else next.add(path)
      return next
    })
  }

  const openRecent = async (item: RecentFile) => {
    const ok = await onOpenPath(item.path)
    if (ok === false) {
      setRecents(removeRecent([item.path]))
      setSelected((previous) => {
        const next = new Set(previous)
        next.delete(item.path)
        return next
      })
    }
  }

  const removeSelected = () => {
    if (selected.size === 0) return
    setRecents(removeRecent([...selected]))
    setSelected(new Set())
  }

  const tools: ToolEntry[] = [
    {
      icon: 'filePlus',
      tone: 'accent',
      title: '创建 PDF',
      desc: '快速将 Microsoft Office 文件、图片和其他文件转换为 PDF。',
      cta: '立即使用',
      onClick: onCreate
    },
    {
      icon: 'layers',
      tone: 'indigo',
      title: '合并文件',
      desc: '合并多个 PDF 并按顺序整理到一个文件中。',
      cta: '立即使用',
      onClick: onMerge
    },
    {
      icon: 'pen',
      tone: 'teal',
      title: '页面整理',
      desc: '拖动缩略图重排页面，旋转、删除、提取或拆分。',
      cta: hasDoc ? '立即使用' : '请先打开 PDF',
      onClick: onOrganize,
      disabled: !hasDoc,
      disabledHint: '请先打开一个 PDF 文档'
    },
    {
      icon: 'folderOpen',
      tone: 'ink',
      title: '打开 PDF',
      desc: '在本机浏览 PDF，进行预览、整理与打印。',
      cta: '立即使用',
      onClick: onOpen
    }
  ]

  return (
    <div className="home">
      <div className="home-shell">
        {/* 左侧导航：对齐 Adobe Acrobat 主页 */}
        <aside className="home-rail">
          <nav className="rail-nav">
            <button
              className={cn('rail-item', filter === 'recent' && 'is-active')}
              onClick={() => setFilter('recent')}
            >
              <Icon name="file" size={15} />
              <span>最近</span>
              <span className="rail-badge">{recents.length}</span>
            </button>
            <button
              className={cn('rail-item', filter === 'starred' && 'is-active')}
              onClick={() => setFilter('starred')}
            >
              <Icon name="star" size={15} />
              <span>已添加星标</span>
              {starredCount > 0 ? <span className="rail-badge">{starredCount}</span> : null}
            </button>
          </nav>

          <div className="rail-group">
            <div className="rail-group-title">其他位置</div>
            <button className="rail-item" onClick={onOpen}>
              <Icon name="folder" size={15} />
              <span>我的计算机</span>
            </button>
            <button className="rail-item" onClick={onCreate}>
              <Icon name="filePlus" size={15} />
              <span>创建 / 合并</span>
            </button>
          </div>

          <div className="rail-privacy">
            <Icon name="shield" size={15} />
            <span>文件只在本机读写，不会上传网络</span>
          </div>
        </aside>

        {/* 主内容 */}
        <div className="home-main">
          <div className="home-top">
            <section className="reco-card">
              <header className="reco-head">
                <h2>为您推荐的工具</h2>
                <button className="btn small-btn" onClick={() => setHelpOpen(true)}>
                  <Icon name="sparkle" size={14} />
                  查看所有功能
                </button>
              </header>
              <div className="tool-grid">
                {tools.map((tool) => (
                  <button
                    key={tool.title}
                    className="tool-item"
                    onClick={tool.onClick}
                    disabled={tool.disabled}
                    title={tool.disabled ? tool.disabledHint : tool.title}
                  >
                    <span className={cn('tool-icon', `tone-${tool.tone}`)}>
                      <Icon name={tool.icon} size={21} />
                    </span>
                    <span className="tool-title">{tool.title}</span>
                    <span className="tool-desc">{tool.desc}</span>
                    <span className="tool-cta">
                      {tool.cta}
                      {!tool.disabled ? <Icon name="arrowRight" size={13} /> : null}
                    </span>
                  </button>
                ))}
              </div>
            </section>

            <aside className={cn('promo-card', officeReady && 'is-ready')}>
              <span className="promo-decor" aria-hidden="true" />
              <span className={cn('promo-icon', officeReady ? 'is-ok' : 'is-warn')}>
                <Icon name={officeReady ? 'check' : 'info'} size={22} />
              </span>
              <h3>{officeReady ? '高保真 Office 转换已就绪' : 'Office 转换说明'}</h3>
              <p>
                {officeReady
                  ? '已检测到本机 LibreOffice，Word / Excel / PPT 将按原版式转换为 PDF。'
                  : '未检测到 LibreOffice 时使用内置近似转换；安装 LibreOffice 后可获得更高保真度。'}
              </p>
              <button className="btn promo-btn" onClick={() => setHelpOpen(true)}>
                {officeReady ? '查看支持格式' : '了解转换方式'}
              </button>
            </aside>
          </div>

          <section className="recent-section">
            <header className="recent-head">
              <h2>{filter === 'starred' ? '已添加星标' : '最近'}</h2>
              <div className="recent-head-right">
                {visible.length > 0 ? (
                  <button className="link-btn recent-clear" onClick={() => setRecents(clearRecent())}>
                    清空列表
                  </button>
                ) : null}
                <div className="view-toggle" role="group" aria-label="切换视图">
                  <button
                    className={cn(mode === 'list' && 'is-active')}
                    onClick={() => switchMode('list')}
                    title="列表视图"
                    aria-label="列表视图"
                  >
                    <Icon name="list" size={16} />
                  </button>
                  <button
                    className={cn(mode === 'grid' && 'is-active')}
                    onClick={() => switchMode('grid')}
                    title="网格视图"
                    aria-label="网格视图"
                  >
                    <Icon name="grid" size={16} />
                  </button>
                </div>
              </div>
            </header>

            {selected.size > 0 ? (
              <div className="bulk-bar">
                <span>已选 {selected.size} 项</span>
                <button className="link-btn danger-text" onClick={removeSelected}>从列表移除</button>
                <button className="link-btn" onClick={() => setSelected(new Set())}>取消选择</button>
              </div>
            ) : null}

            {visible.length === 0 ? (
              <div className="recent-empty">
                <span className="recent-empty-icon"><Icon name={filter === 'starred' ? 'star' : 'file'} size={30} /></span>
                <h3>{filter === 'starred' ? '还没有星标文件' : '还没有最近文件'}</h3>
                <p>
                  {filter === 'starred'
                    ? '在最近文件上点击星标，重要文档会固定在这里。'
                    : '打开或生成的 PDF 会显示在这里，方便下次继续。'}
                </p>
                <button className="btn btn-primary" onClick={onOpen}>
                  <Icon name="folderOpen" size={15} />
                  打开 PDF
                </button>
              </div>
            ) : mode === 'list' ? (
              <div className="recent-table" role="table">
                <div className="recent-row recent-row-head" role="row">
                  <span className="cell-check" />
                  <span className="cell-name">名称</span>
                  <span className="cell-location">位置</span>
                  <span className="cell-time">打开时间</span>
                  <span className="cell-size">大小</span>
                  <span className="cell-actions" />
                </div>
                {visible.map((item) => (
                  <div
                    key={item.path}
                    className={cn('recent-row', selected.has(item.path) && 'is-checked')}
                    role="row"
                    onClick={() => void openRecent(item)}
                    title={item.path}
                  >
                    <span className="cell-check" onClick={(event) => event.stopPropagation()}>
                      <input
                        type="checkbox"
                        checked={selected.has(item.path)}
                        onChange={() => toggleSelect(item.path)}
                        aria-label={`选择 ${item.name}`}
                      />
                    </span>
                    <span className="cell-name">
                      <span className="file-tile" aria-hidden="true">
                        <Icon name="file" size={18} />
                      </span>
                      <span className="file-name-block">
                        <span className="recent-name">{item.name}</span>
                        <span className="recent-sub">{fileExt(item.name)}</span>
                      </span>
                    </span>
                    <span className="cell-location">
                      <Icon name="folder" size={13} />
                      本机
                    </span>
                    <span className="cell-time">{formatRelativeTime(item.openedAt)}</span>
                    <span className="cell-size">{formatBytes(item.size)}</span>
                    <span className="cell-actions" onClick={(event) => event.stopPropagation()}>
                      <button
                        className={cn('row-star', item.starred && 'is-on')}
                        title={item.starred ? '取消星标' : '添加星标'}
                        onClick={() => setRecents(setStarred(item.path, !item.starred))}
                      >
                        <Icon name={item.starred ? 'starFill' : 'star'} size={15} />
                      </button>
                      <button
                        className="icon-btn"
                        title="在文件夹中显示"
                        onClick={() => void api.showItemInFolder(item.path)}
                      >
                        <Icon name="folder" size={15} />
                      </button>
                      <button
                        className="icon-btn danger"
                        title="从最近列表移除"
                        onClick={() => setRecents(removeRecent([item.path]))}
                      >
                        <Icon name="close" size={15} />
                      </button>
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <div className="recent-grid">
                {visible.map((item) => (
                  <article
                    key={item.path}
                    className={cn('recent-card', selected.has(item.path) && 'is-checked')}
                    onClick={() => void openRecent(item)}
                    title={item.path}
                  >
                    <div className="recent-card-top">
                      <input
                        type="checkbox"
                        checked={selected.has(item.path)}
                        onChange={() => toggleSelect(item.path)}
                        onClick={(event) => event.stopPropagation()}
                        aria-label={`选择 ${item.name}`}
                      />
                      <button
                        className={cn('row-star', item.starred && 'is-on')}
                        title={item.starred ? '取消星标' : '添加星标'}
                        onClick={(event) => {
                          event.stopPropagation()
                          setRecents(setStarred(item.path, !item.starred))
                        }}
                      >
                        <Icon name={item.starred ? 'starFill' : 'star'} size={15} />
                      </button>
                    </div>
                    <span className="file-tile file-tile-lg"><Icon name="file" size={30} /></span>
                    <span className="recent-card-name">{item.name}</span>
                    <span className="recent-card-meta">{formatRelativeTime(item.openedAt)} · {formatBytes(item.size)}</span>
                  </article>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>

      {helpOpen ? (
        <Modal
          title="使用指南"
          subtitle="三步完成 PDF 整理与打印，全部处理都在本机完成"
          width={640}
          onClose={() => setHelpOpen(false)}
          footer={
            <button className="btn btn-primary" onClick={() => setHelpOpen(false)}>知道了</button>
          }
        >
          <div className="help-body">
            <ol className="help-steps">
              <li>
                <b>1. 添加文件</b>
                <span>在「创建 / 合并」中拖入 PDF、PNG / JPG 或 Word / Excel / PPT，也可以直接打开已有 PDF。</span>
              </li>
              <li>
                <b>2. 整理页面</b>
                <span>拖动缩略图排序，旋转、复制、删除、提取或按页拆分；所有修改先保存在内存中。</span>
              </li>
              <li>
                <b>3. 另存与打印</b>
                <span>点击「另存为」生成新 PDF；打印前可预览并选择页码范围，再交给 Windows 系统打印对话框。</span>
              </li>
            </ol>
            <div className="help-formats">
              <div><b>PDF</b><span>合并、整理、拆分、打印，保留原页面尺寸或统一 A4</span></div>
              <div><b>PNG / JPG</b><span>自动读取 EXIF 方向，手机照片不会横躺</span></div>
              <div><b>DOCX / XLSX / PPTX</b><span>{officeReady ? '本机 LibreOffice 高保真转换' : '内置近似转换；安装 LibreOffice 效果更佳'}</span></div>
            </div>
            <p className="help-privacy">
              <Icon name="shield" size={14} />
              所有文件只在本机读写，不上传网络；临时文件在退出应用时自动清理。
            </p>
          </div>
        </Modal>
      ) : null}
    </div>
  )
}
