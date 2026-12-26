/**
 * 界面冒烟测试：启动真实 Electron 应用，通过 Chrome DevTools Protocol 驱动界面，
 * 验证「打开 PDF → 预览渲染 → 旋转 / 删除 / 撤销 → 打印范围校验与预览」，
 * 并把关键界面截图保存下来便于人工确认。
 *
 * 用法：node scripts/ui-smoke.mjs
 */
import { spawn } from 'node:child_process'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib'

const root = path.resolve(import.meta.dirname, '..')
const PORT = 9223
const artifacts = path.join(root, 'smoke-artifacts')

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

async function makeFixture() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'justskr-ui-'))
  const file = path.join(dir, '界面测试文档.pdf')
  const doc = await PDFDocument.create()
  const font = await doc.embedFont(StandardFonts.Helvetica)
  for (let i = 0; i < 3; i++) {
    const page = doc.addPage([400, 566])
    page.drawRectangle({ x: 40, y: 380, width: 320, height: 120, color: rgb(0.13, 0.39, 0.92) })
    page.drawText(`JustskrPDF UI Smoke Page ${i + 1}`, { x: 48, y: 430, size: 16, font, color: rgb(1, 1, 1) })
    page.drawText(`paragraph ${i + 1}`, { x: 48, y: 340, size: 12, font, color: rgb(0.1, 0.1, 0.1) })
  }
  await fs.writeFile(file, await doc.save())
  return file
}

class Cdp {
  constructor(ws) {
    this.ws = ws
    this.id = 0
    this.pending = new Map()
    this.logs = []
    ws.addEventListener('message', (event) => {
      const message = JSON.parse(event.data)
      if (message.id && this.pending.has(message.id)) {
        const { resolve, reject } = this.pending.get(message.id)
        this.pending.delete(message.id)
        if (message.error) reject(new Error(message.error.message))
        else resolve(message.result)
        return
      }
      if (message.method === 'Runtime.exceptionThrown') {
        this.logs.push(`[异常] ${message.params.exceptionDetails?.text} ${message.params.exceptionDetails?.exception?.description ?? ''}`)
      }
      if (message.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(message.params.type)) {
        const text = (message.params.args ?? []).map((arg) => arg.value ?? arg.description ?? '').join(' ')
        this.logs.push(`[console.${message.params.type}] ${text}`)
      }
      if (message.method === 'Log.entryAdded' && ['error', 'warning'].includes(message.params.entry.level)) {
        this.logs.push(`[log.${message.params.entry.level}] ${message.params.entry.text}`)
      }
    })
  }

  send(method, params = {}) {
    const id = ++this.id
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject })
      this.ws.send(JSON.stringify({ id, method, params }))
      setTimeout(() => {
        if (this.pending.has(id)) {
          this.pending.delete(id)
          reject(new Error(`CDP 超时：${method}`))
        }
      }, 30000)
    })
  }

  async evaluate(expression) {
    const result = await this.send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
      userGesture: true
    })
    if (result.exceptionDetails) {
      throw new Error(result.exceptionDetails.text ?? '页面脚本执行失败')
    }
    return result.result?.value
  }

  async waitFor(expression, description, timeout = 20000) {
    const deadline = Date.now() + timeout
    while (Date.now() < deadline) {
      try {
        if (await this.evaluate(expression)) return true
      } catch {
        /* 页面可能正在重载 */
      }
      await wait(250)
    }
    throw new Error(`等待超时：${description}`)
  }

  async screenshot(name) {
    const { data } = await this.send('Page.captureScreenshot', { format: 'png' })
    const file = path.join(artifacts, name)
    await fs.writeFile(file, Buffer.from(data, 'base64'))
    return file
  }
}

async function findTarget() {
  const deadline = Date.now() + 30000
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`http://127.0.0.1:${PORT}/json/list`)
      const targets = await response.json()
      const page = targets.find((t) => t.type === 'page' && /^app:|localhost/.test(t.url))
      if (page?.webSocketDebuggerUrl) return page
    } catch {
      /* 还没起来 */
    }
    await wait(400)
  }
  throw new Error('无法连接到应用的调试端口')
}

const results = []
const check = (name, ok, detail = '') => {
  results.push({ name, ok, detail })
  console.log(`  ${ok ? '✅' : '❌'} ${name}${detail ? ` —— ${detail}` : ''}`)
}

async function main() {
  await fs.mkdir(artifacts, { recursive: true })
  const pdf = await makeFixture()
  const electronBin = path.join(root, 'node_modules', 'electron', 'dist', 'electron.exe')

  const child = spawn(
    electronBin,
    ['.', `--remote-debugging-port=${PORT}`, pdf],
    { cwd: root, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, NODE_ENV: 'production' } }
  )
  const stderr = []
  child.stderr.on('data', (chunk) => stderr.push(chunk.toString()))
  child.stdout.on('data', () => undefined)

  let cdp = null
  try {
    const target = await findTarget()
    const ws = new WebSocket(target.webSocketDebuggerUrl)
    await new Promise((resolve, reject) => {
      ws.addEventListener('open', resolve, { once: true })
      ws.addEventListener('error', () => reject(new Error('调试通道连接失败')), { once: true })
    })
    cdp = new Cdp(ws)
    await cdp.send('Runtime.enable')
    await cdp.send('Page.enable')
    await cdp.send('Log.enable')

    // 1) 应用启动并自动打开命令行传入的 PDF
    await cdp.waitFor('Boolean(document.querySelector(".doc-name"))', '页面整理界面出现')
    await cdp.waitFor('document.querySelectorAll(".thumb").length === 3', '三个页面缩略图')
    const docName = await cdp.evaluate('document.querySelector(".doc-name").textContent')
    check('启动后打开命令行传入的 PDF', docName.includes('界面测试文档'), docName)

    // 2) 主预览画布确实渲染出内容（不是空白）
    await cdp.waitFor('document.querySelector(".page-canvas")?.width > 100', '预览画布尺寸')
    const painted = await cdp.evaluate(`(() => {
      const canvas = document.querySelector('.page-canvas')
      const ctx = canvas.getContext('2d')
      const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data
      let colored = 0
      for (let i = 0; i < data.length; i += 4 * 97) {
        if (data[i] < 240 || data[i + 1] < 240 || data[i + 2] < 240) colored++
      }
      return colored
    })()`)
    check('PDF.js 在渲染进程中成功绘制页面', painted > 50, `非白像素采样 ${painted} 个`)
    await cdp.screenshot('01-organize.png')

    // 3) 缩略图点击切换页码
    await cdp.evaluate('document.querySelectorAll(".thumb")[2].click()')
    await cdp.waitFor('document.querySelector(".page-indicator input").value === "3"', '切到第 3 页')
    check('点击缩略图切换页码', true, '当前页 3')

    // 4) 旋转当前页
    await cdp.evaluate(`(() => {
      const btn = [...document.querySelectorAll('.preview-toolbar button')].find((b) => b.textContent.includes('旋转'))
      btn.click()
    })()`)
    await cdp.waitFor('Boolean(document.querySelector(".thumb-rot"))', '缩略图显示旋转角度')
    const rot = await cdp.evaluate('document.querySelector(".thumb-rot").textContent')
    const dirtyMarked = await cdp.evaluate('Boolean(document.querySelector(".dot-dirty"))')
    check('旋转页面并标记未保存', rot === '90°' && dirtyMarked, `旋转 ${rot}`)

    // 5) 删除页面 + 撤销
    await cdp.evaluate(`(() => {
      const btn = [...document.querySelectorAll('.preview-toolbar button')].find((b) => b.textContent.includes('删除'))
      btn.click()
    })()`)
    await cdp.waitFor('document.querySelectorAll(".thumb").length === 2', '删除后剩 2 页')
    await cdp.evaluate(`(() => {
      const btn = [...document.querySelectorAll('.doc-actions button')].find((b) => b.textContent.includes('撤销'))
      btn.click()
    })()`)
    await cdp.waitFor('document.querySelectorAll(".thumb").length === 3', '撤销后恢复 3 页')
    check('删除页面与撤销生效', true, '3 → 2 → 3')

    // 5b) 勾选多页后批量旋转 / 批量删除
    await cdp.evaluate(`(() => {
      document.querySelectorAll('.thumb-check')[0].click()
      document.querySelectorAll('.thumb-check')[1].click()
    })()`)
    await cdp.waitFor('document.querySelectorAll(".thumb-check:checked").length === 2', '勾选两页')
    await cdp.screenshot('06-batch-select.png')
    await cdp.evaluate(`(() => {
      const btn = [...document.querySelectorAll('.doc-actions button')].find((b) => b.textContent.includes('旋转所选'))
      btn.click()
    })()`)
    await cdp.waitFor('document.querySelectorAll(".thumb-rot").length === 3', '批量旋转生效')
    await cdp.evaluate(`(() => {
      const btn = [...document.querySelectorAll('.doc-actions button')].find((b) => b.textContent.includes('删除所选'))
      btn.click()
    })()`)
    await cdp.waitFor('document.querySelectorAll(".thumb").length === 1', '批量删除后剩 1 页')
    await cdp.evaluate(`(() => {
      const btn = [...document.querySelectorAll('.doc-actions button')].find((b) => b.textContent.includes('撤销'))
      btn.click()
    })()`)
    await cdp.waitFor('document.querySelectorAll(".thumb").length === 3', '撤销批量删除')
    check('勾选后可批量旋转与删除', true, '批量旋转 2 页，删除 2 页后撤销恢复')

    // 6) 打印对话框：非法页码给出提示，合法范围生成预览
    await cdp.evaluate(`(() => {
      const btn = [...document.querySelectorAll('.doc-actions button')].find((b) => b.textContent.includes('打印'))
      btn.click()
    })()`)
    await cdp.waitFor('Boolean(document.querySelector(".modal"))', '打印对话框打开')

    await cdp.evaluate(`(() => {
      const radios = document.querySelectorAll('input[name="range"]')
      radios[2].click()
    })()`)
    await cdp.evaluate(`(() => {
      const input = document.querySelector('.print-setup .input')
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set
      setter.call(input, '99')
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })()`)
    await cdp.waitFor('Boolean(document.querySelector(".field-error"))', '非法页码提示')
    const rangeError = await cdp.evaluate('document.querySelector(".field-error")?.textContent ?? ""')
    check('无效页码给出清晰提示', rangeError.includes('共 3 页'), rangeError)
    await cdp.screenshot('02-print-invalid.png')

    await cdp.evaluate(`(() => {
      const input = document.querySelector('.print-setup .input')
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set
      setter.call(input, '1-2')
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })()`)
    await cdp.waitFor('!document.querySelector(".field-error")', '错误提示消失')

    await cdp.evaluate(`(() => {
      const btn = [...document.querySelectorAll('.modal-foot button')].find((b) => b.textContent.includes('生成打印预览'))
      btn.click()
    })()`)
    await cdp.waitFor('document.querySelectorAll(".print-preview-page").length === 2', '打印预览两页', 30000)
    check('打印预览按所选范围渲染', true, '2 页预览图')
    await cdp.screenshot('03-print-preview.png')

    // 7) 首页 / 合并页截图
    await cdp.evaluate(`(() => {
      const btn = [...document.querySelectorAll('.modal-foot button')].find((b) => b.textContent.includes('取消'))
      btn.click()
    })()`)
    await cdp.evaluate(`document.querySelectorAll('.nav-item')[0].click()`)
    await cdp.waitFor('!document.querySelector(".home").closest(".view-layer.is-hidden")', '首页显示')
    // 上次运行可能把视图留在网格模式；先切回列表，保证断言与截图稳定
    await cdp.evaluate(`document.querySelector('.view-toggle button[aria-label="列表视图"]').click()`)
    await cdp.waitFor('document.querySelectorAll(".recent-row:not(.recent-row-head)").length >= 1', '列表视图')
    await wait(5200) // 等待操作提示自动消失，得到干净的首页截图
    const recentRows = await cdp.evaluate('document.querySelectorAll(".recent-row:not(.recent-row-head)").length')
    const sizeText = await cdp.evaluate('document.querySelector(".recent-row:not(.recent-row-head) .cell-size")?.textContent ?? ""')
    check('最近文件列表记录当前文档', recentRows >= 1, `${recentRows} 条记录`)
    check('最近文件大小正确（未被 pdf.js detach 清零）', sizeText !== '0 B', sizeText)
    await cdp.screenshot('04-home.png')

    // 7b) 网格视图 + 星标筛选 + 使用指南弹窗
    await cdp.evaluate(`document.querySelector('.view-toggle button[aria-label="网格视图"]').click()`)
    await cdp.waitFor('document.querySelectorAll(".recent-card").length >= 1', '网格视图')
    await cdp.screenshot('07-home-grid.png')
    await cdp.evaluate(`document.querySelector('.recent-card .row-star').click()`)
    await cdp.evaluate(`[...document.querySelectorAll('.rail-item')].find((b) => b.textContent.includes('已添加星标')).click()`)
    await cdp.waitFor('document.querySelectorAll(".recent-card").length >= 1', '星标筛选')
    await cdp.screenshot('08-home-starred.png')
    await cdp.evaluate(`[...document.querySelectorAll('.rail-item')].find((b) => b.textContent.trim().startsWith('最近')).click()`)
    await cdp.evaluate(`[...document.querySelectorAll('.reco-head button')].find((b) => b.textContent.includes('查看所有功能')).click()`)
    await cdp.waitFor('Boolean(document.querySelector(".help-body"))', '使用指南弹窗')
    await cdp.screenshot('09-home-help.png')
    await cdp.evaluate(`[...document.querySelectorAll('.modal-foot button')].find((b) => b.textContent.includes('知道了')).click()`)
    check('网格视图、星标筛选与使用指南可用', true)
    await cdp.evaluate(`document.querySelectorAll('.nav-item')[1].click()`)
    await wait(500)
    await cdp.screenshot('05-merge-empty.png')
    check('首页与合并页可正常切换', true)

    const seriousLogs = cdp.logs.filter((line) => !line.includes('Electron Security Warning'))
    check('渲染进程无异常日志', seriousLogs.length === 0, seriousLogs.slice(0, 3).join(' | '))
    if (seriousLogs.length > 0) console.log(seriousLogs.join('\n'))
  } catch (err) {
    check('界面冒烟流程', false, err.message)
    if (cdp) {
      try {
        await cdp.screenshot('99-failure.png')
      } catch {
        /* ignore */
      }
      console.log(cdp.logs.join('\n'))
    }
    if (stderr.length) console.log(stderr.join(''))
  } finally {
    try {
      child.kill()
    } catch {
      /* ignore */
    }
    await wait(800)
  }

  const passed = results.filter((item) => item.ok).length
  console.log(`\n界面冒烟测试：${passed}/${results.length} 项通过`)
  console.log(`截图目录：${artifacts}`)
  process.exit(passed === results.length ? 0 : 1)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
