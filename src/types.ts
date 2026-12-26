import type { PDFDocumentProxy } from './lib/pdf'

export type View = 'home' | 'merge' | 'organize'

export interface PageItem {
  id: string
  sourceIndex: number
  rotation: number
}

export interface LoadedDoc {
  path: string
  name: string
  pageCount: number
  pages: PageItem[]
  doc: PDFDocumentProxy
}

export type ToastKind = 'info' | 'success' | 'error'

export interface ToastAction {
  label: string
  onClick: () => void
}

export interface ToastItem {
  id: string
  kind: ToastKind
  message: string
  action?: ToastAction
}
