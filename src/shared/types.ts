import type { InputKind } from './fileTypes'

/** 通过文件选择器 / 拖放拿到的文件信息 */
export interface PickedFile {
  path: string
  name: string
  ext: string
  kind: InputKind | null
  size: number
  /** 不可用时的原因（展示在列表里） */
  problem?: string
}

export interface MergeOptions {
  /** original：各来源保留原始页面尺寸；a4：PDF / 图片 / Office 全部统一到 A4 */
  paper: 'original' | 'a4'
  /** 统一 A4 时的纸张方向；auto 表示跟随第一页的方向 */
  orientation: 'auto' | 'portrait' | 'landscape'
  /** 统一 A4 时的页边距（毫米），对所有来源一致生效 */
  marginMm: number
}

export interface MergeFileInput {
  path: string
  kind: InputKind
}

export interface MergeRequest {
  files: MergeFileInput[]
  outputPath: string
  options: MergeOptions
}

export type MergeResult =
  | { ok: true; outputPath: string; pageCount: number; warnings: string[] }
  | { ok: false; error: string }

export interface PageSpec {
  sourceIndex: number
  rotation: number
}

export interface ApplyEditsRequest {
  sourcePath: string
  pages: PageSpec[]
  outputPath: string
}

export type ApplyEditsResult =
  | { ok: true; outputPath: string; pageCount: number }
  | { ok: false; error: string }

export interface SplitRequest {
  sourcePath: string
  pages: PageSpec[]
  outputDir: string
  baseName: string
}

export type SplitResult =
  | { ok: true; files: string[] }
  | { ok: false; error: string }

export interface BuildTempRequest {
  sourcePath: string
  pages: PageSpec[]
}

export type BuildTempResult =
  | { ok: true; path: string }
  | { ok: false; error: string }

export interface PrintPageImage {
  /** image/jpeg 或 image/png 的 data URL */
  dataUrl: string
  /** 该页在 PDF 中的物理尺寸（pt） */
  widthPt: number
  heightPt: number
}

export interface PrintRequest {
  jobName: string
  pages: PrintPageImage[]
}

export type PrintResult =
  | { ok: true }
  | { ok: false; canceled?: boolean; error: string }

export interface Capabilities {
  libreOffice: { available: boolean; path?: string }
  officeFallback: boolean
  helper: string
  versions: { app: string; electron: string; chrome: string; node: string }
}

export interface TaskProgress {
  task: 'merge' | 'print' | 'convert' | 'save'
  index?: number
  percent: number
  message: string
  status?: 'running' | 'done' | 'error'
}

/** 单次打印页数上限（超过时要求分批打印） */
export const MAX_PRINT_PAGES = 300

/**
 * 单次打印任务允许的页面图像总量上限（data URL 字符数，约 120 MB）。
 * 打印是逐页渲染成图片再交给 Chromium，页数过多会同时撑爆渲染进程内存与 IPC 载荷。
 */
export const PRINT_BYTES_BUDGET = 120 * 1024 * 1024

/** preload 暴露给渲染进程的受控接口 */
export interface JustskrApi {
  capabilities(): Promise<Capabilities>
  initialFile(): Promise<string | null>
  pickInputFiles(): Promise<PickedFile[]>
  pickPdf(): Promise<PickedFile | null>
  pickOutputPdf(defaultName: string): Promise<string | null>
  pickDirectory(title?: string): Promise<string | null>
  inspectPaths(paths: string[]): Promise<PickedFile[]>
  getPathForFile(file: File): string
  readFile(path: string): Promise<ArrayBuffer>
  mergePdfs(request: MergeRequest): Promise<MergeResult>
  applyEdits(request: ApplyEditsRequest): Promise<ApplyEditsResult>
  splitPdf(request: SplitRequest): Promise<SplitResult>
  buildTempPdf(request: BuildTempRequest): Promise<BuildTempResult>
  printPages(request: PrintRequest): Promise<PrintResult>
  openPath(path: string): Promise<void>
  showItemInFolder(path: string): Promise<void>
  setDirty(dirty: boolean): void
  onProgress(listener: (progress: TaskProgress) => void): () => void
}
