import type { Capabilities } from '@shared/types'
import type { View } from '../types'
import { cn } from '../lib/api'
import { Icon } from './Icons'

interface Props {
  view: View
  hasDoc: boolean
  docName?: string
  dirty: boolean
  capabilities: Capabilities | null
  onNavigate: (view: View) => void
  onOpenPdf: () => void
}

export function TopBar({ view, hasDoc, docName, dirty, capabilities, onNavigate, onOpenPdf }: Props) {
  const officeReady = capabilities?.libreOffice.available
  return (
    <header className="topbar">
      <div className="brand" onClick={() => onNavigate('home')} role="presentation">
        <div className="brand-mark"><Icon name="logo" size={19} /></div>
        <div className="brand-text">
          <span className="brand-name">JustskrPDF</span>
          <span className="brand-sub">
            {docName ? `${docName}${dirty ? ' · 未保存' : ''}` : '本地 PDF 工作台'}
          </span>
        </div>
      </div>

      <nav className="nav">
        <button className={cn('nav-item', view === 'home' && 'is-active')} onClick={() => onNavigate('home')}>
          首页
        </button>
        <button className={cn('nav-item', view === 'merge' && 'is-active')} onClick={() => onNavigate('merge')}>
          创建 / 合并
        </button>
        <button
          className={cn('nav-item', view === 'organize' && 'is-active')}
          onClick={() => hasDoc && onNavigate('organize')}
          disabled={!hasDoc}
          title={hasDoc ? '整理当前 PDF 页面' : '请先打开一个 PDF'}
        >
          页面整理
        </button>
      </nav>

      <div className="topbar-right">
        <span
          className={cn('chip', officeReady ? 'chip-ok' : 'chip-warn')}
          title={
            officeReady
              ? `Office 转换使用 LibreOffice：${capabilities?.libreOffice.path ?? ''}`
              : '未检测到 LibreOffice，Office 文档将使用内置近似转换'
          }
        >
          {officeReady ? 'Office 高保真转换' : 'Office 近似转换'}
        </span>
        <button className="btn btn-primary" onClick={onOpenPdf}>
          <Icon name="folderOpen" size={16} />
          打开 PDF
        </button>
      </div>
    </header>
  )
}
