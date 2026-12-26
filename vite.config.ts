import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { fileURLToPath } from 'node:url'

const sharedDir = fileURLToPath(new URL('./src/shared', import.meta.url))

// 生产环境使用严格策略：只允许应用自身的脚本；开发环境额外允许 Vite 的 HMR 内联脚本与 WebSocket。
const PROD_CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'"
].join('; ')

const DEV_CSP = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'self' http://localhost:5175 ws://localhost:5175 data: blob:",
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'"
].join('; ')

export default defineConfig({
  base: './',
  plugins: [
    react(),
    {
      name: 'justskr-csp',
      transformIndexHtml(html, ctx) {
        return html.replace('__CSP__', ctx.server ? DEV_CSP : PROD_CSP)
      }
    }
  ],
  resolve: {
    alias: {
      '@shared': sharedDir
    }
  },
  server: {
    port: 5175,
    strictPort: true
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    assetsInlineLimit: 0,
    chunkSizeWarningLimit: 4096
  }
})
