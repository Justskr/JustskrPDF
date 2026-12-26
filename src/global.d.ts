import type { JustskrApi } from './shared/types'

declare global {
  interface Window {
    justskr: JustskrApi
  }
}

export {}
