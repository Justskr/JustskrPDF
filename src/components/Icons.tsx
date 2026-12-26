import type { ReactNode } from 'react'
import { cn } from '../lib/api'

export type IconName =
  | 'logo'
  | 'filePlus'
  | 'layers'
  | 'folderOpen'
  | 'upload'
  | 'arrowRight'
  | 'arrowUp'
  | 'arrowDown'
  | 'close'
  | 'undo'
  | 'redo'
  | 'rotate'
  | 'copy'
  | 'trash'
  | 'download'
  | 'split'
  | 'print'
  | 'save'
  | 'check'
  | 'alert'
  | 'info'
  | 'chevronDown'
  | 'zoomIn'
  | 'zoomOut'
  | 'fitPage'
  | 'fitWidth'
  | 'shield'
  | 'grip'
  | 'sparkle'
  | 'file'
  | 'image'
  | 'table'
  | 'presentation'
  | 'external'
  | 'folder'
  | 'star'
  | 'starFill'
  | 'list'
  | 'grid'
  | 'pen'
  | 'more'

function shape(name: IconName): ReactNode {
  switch (name) {
    case 'logo':
      return (
        <>
          <path d="M7 4.5h7.5L19 9v10.5H7z" />
          <path d="M14.5 4.5V9H19" />
          <path d="M4 8v11.5h9" opacity=".55" />
          <path d="M10 12.5h6M10 16h4" opacity=".75" />
        </>
      )
    case 'filePlus':
      return (
        <>
          <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
          <path d="M14 3v5h5M12 12v6M9 15h6" />
        </>
      )
    case 'layers':
      return (
        <>
          <path d="m12 3 8.5 4.5L12 12 3.5 7.5 12 3Z" />
          <path d="m3.5 12 8.5 4.5 8.5-4.5" />
          <path d="m3.5 16.5 8.5 4.5 8.5-4.5" opacity=".55" />
        </>
      )
    case 'folderOpen':
      return (
        <>
          <path d="M4 19.5h15.5a1.5 1.5 0 0 0 1.45-1.1L23 12H7.6a2 2 0 0 0-1.9 1.4L3 19.5Z" />
          <path d="M3 19.5V6a1.5 1.5 0 0 1 1.5-1.5h4.2l2 2.3h6.8A1.5 1.5 0 0 1 19 8.3V12" />
        </>
      )
    case 'upload':
      return (
        <>
          <path d="M12 16V4M7.5 8.5 12 4l4.5 4.5" />
          <path d="M4 16.5v1.7A1.8 1.8 0 0 0 5.8 20h12.4a1.8 1.8 0 0 0 1.8-1.8v-1.7" />
        </>
      )
    case 'arrowRight':
      return <><path d="M4.5 12h15" /><path d="m13.5 6 6 6-6 6" /></>
    case 'arrowUp':
      return <><path d="M12 19.5v-15" /><path d="m6 10.5 6-6 6 6" /></>
    case 'arrowDown':
      return <><path d="M12 4.5v15" /><path d="m6 13.5 6 6 6-6" /></>
    case 'close':
      return <><path d="M18 6 6 18M6 6l12 12" /></>
    case 'undo':
      return <><path d="M9 14 4 9l5-5" /><path d="M4 9h9.5A5.5 5.5 0 0 1 19 14.5v.5" /></>
    case 'redo':
      return <><path d="m15 14 5-5-5-5" /><path d="M20 9h-9.5A5.5 5.5 0 0 0 5 14.5v.5" /></>
    case 'rotate':
      return (
        <>
          <path d="M20.5 12a8.5 8.5 0 1 1-2.49-6.01" />
          <path d="M21 3.5V10h-6.5" />
        </>
      )
    case 'copy':
      return (
        <>
          <rect x="9" y="9" width="11.5" height="11.5" rx="2" />
          <path d="M5.5 15H4.8A1.8 1.8 0 0 1 3 13.2V4.8A1.8 1.8 0 0 1 4.8 3h8.4A1.8 1.8 0 0 1 15 4.8v.7" />
        </>
      )
    case 'trash':
      return (
        <>
          <path d="M3.5 6.5h17" />
          <path d="M8.5 6.5V4.2h7v2.3" />
          <path d="m18.5 6.5-.9 13.2a1.3 1.3 0 0 1-1.3 1.2H7.7a1.3 1.3 0 0 1-1.3-1.2L5.5 6.5" />
          <path d="M10 10.5v6M14 10.5v6" />
        </>
      )
    case 'download':
      return <><path d="M12 3.5v12M7.5 11l4.5 4.5L16.5 11" /><path d="M4 20.5h16" /></>
    case 'split':
      return (
        <>
          <rect x="3" y="4" width="7" height="16" rx="1.5" />
          <rect x="14" y="4" width="7" height="16" rx="1.5" />
          <path d="M12 4v16" strokeDasharray="2 3" opacity=".7" />
        </>
      )
    case 'print':
      return (
        <>
          <path d="M6.5 9V3.5h11V9" />
          <rect x="3.5" y="9" width="17" height="8" rx="2" />
          <path d="M8 17h8v3.5H8z" />
        </>
      )
    case 'save':
      return (
        <>
          <path d="M19 20.5H5A1.5 1.5 0 0 1 3.5 19V5A1.5 1.5 0 0 1 5 3.5h11L20.5 8v11A1.5 1.5 0 0 1 19 20.5Z" />
          <path d="M7 20.5V13h10v7.5M7 3.5v5h7" />
        </>
      )
    case 'check':
      return <><path d="m4.5 12.5 5 5 10-11" /></>
    case 'alert':
      return <><path d="M12 3.5 2.8 20.5h18.4L12 3.5Z" /><path d="M12 10v4.5M12 17.6v.4" /></>
    case 'info':
      return <><circle cx="12" cy="12" r="8.5" /><path d="M12 11v5M12 7.8v.4" /></>
    case 'chevronDown':
      return <><path d="m6.5 9.5 5.5 5 5.5-5" /></>
    case 'zoomIn':
      return <><circle cx="10.8" cy="10.8" r="7.3" /><path d="m16.2 16.2 4.3 4.3M10.8 7.8v6M7.8 10.8h6" /></>
    case 'zoomOut':
      return <><circle cx="10.8" cy="10.8" r="7.3" /><path d="m16.2 16.2 4.3 4.3M7.8 10.8h6" /></>
    case 'fitPage':
      return <><path d="M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4" /><rect x="8.5" y="8.5" width="7" height="7" rx="1" opacity=".6" /></>
    case 'fitWidth':
      return <><path d="M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4" /><path d="M4 12h16" opacity=".6" /></>
    case 'shield':
      return <><path d="M12 21.5s8-4 8-10V5.2L12 2.5 4 5.2V11.5c0 6 8 10 8 10Z" /><path d="m8.8 11.6 2.3 2.3 4.2-4.4" /></>
    case 'grip':
      return (
        <>
          <circle cx="9" cy="6.5" r="1.2" fill="currentColor" stroke="none" />
          <circle cx="15" cy="6.5" r="1.2" fill="currentColor" stroke="none" />
          <circle cx="9" cy="12" r="1.2" fill="currentColor" stroke="none" />
          <circle cx="15" cy="12" r="1.2" fill="currentColor" stroke="none" />
          <circle cx="9" cy="17.5" r="1.2" fill="currentColor" stroke="none" />
          <circle cx="15" cy="17.5" r="1.2" fill="currentColor" stroke="none" />
        </>
      )
    case 'sparkle':
      return <><path d="m12 3 1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3Z" /><path d="M19 16.5v3M17.5 18h3" opacity=".6" /></>
    case 'file':
      return <><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" /><path d="M14 3v5h5M8.5 13h7M8.5 17h4.5" /></>
    case 'image':
      return <><rect x="3" y="3.5" width="18" height="17" rx="2" /><circle cx="9" cy="9.5" r="1.8" /><path d="m21 15.5-4.8-4.8L7 20" /></>
    case 'table':
      return <><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M3 9.5h18M3 15h18M9.5 4v16M15 4v16" /></>
    case 'presentation':
      return <><path d="M3.5 3.5h17V15h-17z" /><path d="M12 15v4M8 21h8" /></>
    case 'external':
      return <><path d="M14 4h6v6M20 4l-8.5 8.5" /><path d="M18 13.5v5A1.5 1.5 0 0 1 16.5 20h-12A1.5 1.5 0 0 1 3 18.5v-12A1.5 1.5 0 0 1 4.5 5h5" /></>
    case 'folder':
      return <><path d="M3.5 19.5V6A1.5 1.5 0 0 1 5 4.5h4l2 2.3h8A1.5 1.5 0 0 1 20.5 8v11.5a1.5 1.5 0 0 1-1.5 1.5H5a1.5 1.5 0 0 1-1.5-1.5Z" /></>
    case 'star':
      return <path d="m12 3.2 2.6 5.3 5.9.85-4.25 4.14 1 5.85L12 16.6l-5.25 2.74 1-5.85L3.5 9.35l5.9-.85L12 3.2Z" />
    case 'starFill':
      return <path fill="currentColor" stroke="none" d="m12 3.2 2.6 5.3 5.9.85-4.25 4.14 1 5.85L12 16.6l-5.25 2.74 1-5.85L3.5 9.35l5.9-.85L12 3.2Z" />
    case 'list':
      return <><path d="M8.5 6h12M8.5 12h12M8.5 18h12" /><path d="M4 6h.01M4 12h.01M4 18h.01" /></>
    case 'grid':
      return (
        <>
          <rect x="4" y="4" width="6.5" height="6.5" rx="1.2" />
          <rect x="13.5" y="4" width="6.5" height="6.5" rx="1.2" />
          <rect x="4" y="13.5" width="6.5" height="6.5" rx="1.2" />
          <rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.2" />
        </>
      )
    case 'pen':
      return <><path d="m15 4.5 4.5 4.5L8 20.5 3.5 21l.5-4.5L15 4.5Z" /><path d="m13 6.5 4.5 4.5" /></>
    case 'more':
      return (
        <>
          <circle cx="5" cy="12" r="1.4" fill="currentColor" stroke="none" />
          <circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none" />
          <circle cx="19" cy="12" r="1.4" fill="currentColor" stroke="none" />
        </>
      )
    default:
      return null
  }
}

interface Props {
  name: IconName
  size?: number
  className?: string
}

export function Icon({ name, size = 18, className }: Props) {
  return (
    <svg
      className={cn('icon', className)}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {shape(name)}
    </svg>
  )
}
