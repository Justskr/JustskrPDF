import { build } from 'esbuild'
import { build as viteBuild } from 'vite'
import path from 'node:path'
import fs from 'node:fs/promises'

const root = path.resolve(import.meta.dirname, '..')
const outdir = path.join(root, 'dist-electron')

async function main() {
  await fs.rm(outdir, { recursive: true, force: true })

  await viteBuild({ root, configFile: path.join(root, 'vite.config.ts'), logLevel: 'info' })

  const common = {
    platform: 'node',
    target: 'node22',
    format: 'cjs',
    bundle: true,
    sourcemap: true,
    external: ['electron'],
    outdir,
    logLevel: 'info',
    define: { 'process.env.NODE_ENV': JSON.stringify('production') }
  }
  await build({ ...common, entryPoints: [path.join(root, 'electron/main.ts')] })
  await build({ ...common, entryPoints: [path.join(root, 'electron/preload.ts')] })
  console.log('[build] 完成：dist/ 与 dist-electron/')
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
