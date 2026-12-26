/**
 * 打包产物验证：用 release 里真正的 exe 启动应用，确认窗口能打开、PDF.js 能渲染、
 * 并截图留证。用法：node scripts/verify-release.mjs [exe 路径] [调试端口]
 */
import { spawn } from 'node:child_process'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib'

const root = path.resolve(import.meta.dirname, '..')
const exe = process.argv[2] ?? path.join(root, 'release', 'win-unpacked', 'JustskrPDF.exe')
const port = Number(process.argv[3] ?? 9400)
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'justskr-release-'))
const pdf = path.join(dir, '打包验证.pdf')
const doc = await PDFDocument.create()
const font = await doc.embedFont(StandardFonts.Helvetica)
const pdfPage = doc.addPage([420, 595])
pdfPage.drawRectangle({ x: 40, y: 420, width: 340, height: 100, color: rgb(0.13, 0.39, 0.92) })
pdfPage.drawText('JustskrPDF packaged build', { x: 52, y: 460, size: 18, font, color: rgb(1, 1, 1) })
await fs.writeFile(pdf, await doc.save())

console.log(`启动：${exe}`)
const child = spawn(exe, [`--remote-debugging-port=${port}`, pdf], { stdio: 'ignore' })
const started = Date.now()

let page
for (let i = 0; i < 240 && !page; i++) {
  await wait(500)
  try {
    const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()
    page = list.find((t) => t.type === 'page' && /^app:/.test(t.url))
  } catch {
    /* 便携版解压需要时间 */
  }
}
if (!page) {
  console.log('❌ 未能连接到应用窗口')
  child.kill()
  process.exit(1)
}
console.log(`✅ 窗口已启动，用时 ${((Date.now() - started) / 1000).toFixed(1)} 秒，页面地址 ${page.url}`)

const ws = new WebSocket(page.webSocketDebuggerUrl)
await new Promise((resolve) => ws.addEventListener('open', resolve, { once: true }))
let id = 0
const pending = new Map()
ws.addEventListener('message', (event) => {
  const message = JSON.parse(event.data)
  if (message.id && pending.has(message.id)) {
    pending.get(message.id)(message.result)
    pending.delete(message.id)
  }
})
const send = (method, params = {}) =>
  new Promise((resolve) => {
    const current = ++id
    pending.set(current, resolve)
    ws.send(JSON.stringify({ id: current, method, params }))
  })
const ev = async (expression) =>
  (await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })).result?.value

let ok = true
const check = (name, passed, detail = '') => {
  console.log(`  ${passed ? '✅' : '❌'} ${name}${detail ? ` —— ${detail}` : ''}`)
  if (!passed) ok = false
}

const deadline = Date.now() + 30000
while (Date.now() < deadline && !(await ev('Boolean(document.querySelector(".doc-name"))'))) await wait(300)
const name = await ev('document.querySelector(".doc-name")?.textContent ?? ""')
check('命令行传入的 PDF 自动打开', name.includes('打包验证'), name)

const ready = Date.now() + 20000
while (Date.now() < ready && !(await ev('document.querySelector(".page-canvas")?.width > 100'))) await wait(300)
const painted = await ev(`(() => {
  const canvas = document.querySelector('.page-canvas')
  if (!canvas || !canvas.width) return 0
  const data = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data
  let n = 0
  for (let i = 0; i < data.length; i += 4 * 61) if (data[i] < 240 || data[i + 1] < 240 || data[i + 2] < 240) n++
  return n
})()`)
check('PDF.js 在打包后的应用里正常渲染', painted > 20, `非白像素采样 ${painted}`)

const fontOk = await ev('document.querySelectorAll(".thumb").length')
check('缩略图导航渲染', fontOk === 1, `${fontOk} 页`)

const shot = await send('Page.captureScreenshot', { format: 'png' })
await fs.mkdir(path.join(root, 'smoke-artifacts'), { recursive: true })
const shotPath = path.join(root, 'smoke-artifacts', `release-${path.basename(path.dirname(exe))}.png`)
await fs.writeFile(shotPath, Buffer.from(shot.data, 'base64'))
console.log(`截图：${shotPath}`)

ws.close()
child.kill()
await wait(1200)
process.exit(ok ? 0 : 1)
