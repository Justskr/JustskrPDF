import { context } from 'esbuild'
import { spawn } from 'node:child_process'
import { createServer } from 'vite'
import path from 'node:path'
import process from 'node:process'

const root = path.resolve(import.meta.dirname, '..')
const outdir = path.join(root, 'dist-electron')

async function watchElectron() {
  const common = {
    platform: 'node',
    target: 'node22',
    format: 'cjs',
    bundle: true,
    sourcemap: true,
    external: ['electron'],
    outdir,
    logLevel: 'info',
    define: { 'process.env.NODE_ENV': JSON.stringify('development') }
  }
  const mainCtx = await context({ ...common, entryPoints: [path.join(root, 'electron/main.ts')] })
  const preloadCtx = await context({ ...common, entryPoints: [path.join(root, 'electron/preload.ts')] })
  await Promise.all([mainCtx.rebuild(), preloadCtx.rebuild()])
  await Promise.all([mainCtx.watch(), preloadCtx.watch()])
}

async function main() {
  await watchElectron()

  const server = await createServer({ root, configFile: path.join(root, 'vite.config.ts') })
  await server.listen()
  const url = server.resolvedUrls?.local?.[0] ?? 'http://localhost:5175/'
  console.log(`[dev] 渲染进程地址：${url}`)

  const electronBin = process.platform === 'win32'
    ? path.join(root, 'node_modules', 'electron', 'dist', 'electron.exe')
    : path.join(root, 'node_modules', '.bin', 'electron')

  const child = spawn(electronBin, ['.'], {
    cwd: root,
    stdio: 'inherit',
    env: { ...process.env, VITE_DEV_SERVER_URL: url, NODE_ENV: 'development' }
  })

  const shutdown = async (code = 0) => {
    try { await server.close() } catch { /* ignore */ }
    process.exit(code)
  }
  child.on('close', (code) => shutdown(code ?? 0))
  process.on('SIGINT', () => { child.kill(); shutdown(0) })
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
