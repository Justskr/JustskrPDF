# 交接说明（给接手修改的 AI / 开发者）

这是一份可直接接手修改的 Electron 桌面应用源码包，应用名 **JustskrPDF**：Windows 简体中文 PDF 工作台，第一版聚焦「合并/创建 PDF、页面整理、阅读预览、打印」。所有文件本机处理，不联网。

## 一分钟跑起来

```powershell
npm install            # 需要 Node ≥ 22.12；国内建议先设镜像
npm run dev            # 开发模式（Vite + Electron 热更新）
npm start              # 生产构建后启动
npm test               # 单元测试 34 项
npm run e2e            # 主进程自检 18 项（真实读写 PDF、Office 内置转换、EXIF 转正、统一 A4）
npm run build; npm run smoke   # 界面冒烟 13 项（CDP 驱动真实窗口，截图落 smoke-artifacts/）
npm run package        # 打两种产物：安装包 exe、便携 ZIP（自动清理 win-unpacked 等中间文件）
```

国内网络注意：

```powershell
npm config set registry https://registry.npmmirror.com/
$env:ELECTRON_MIRROR = "https://npmmirror.com/mirrors/electron/"
# 若 electron 二进制没下下来：
node node_modules/electron/install.js
# 打包时还需要：
$env:ELECTRON_BUILDER_BINARIES_MIRROR = "https://npmmirror.com/mirrors/electron-builder-binaries/"
```

## 代码地图

| 位置 | 职责 | 修改时的注意点 |
| --- | --- | --- |
| `electron/main.ts` | 窗口、`app://bundle/` 协议、菜单、未保存拦截、命令行打开 PDF | 生产不用 `file://`，改协议处理要保留路径越界检查 |
| `electron/preload.ts` | 唯一暴露给渲染进程的 API（`window.justskr`） | 对象被 contextBridge 冻结；新增能力必须同步 `src/shared/types.ts` |
| `electron/ipc.ts` | 全部 IPC handler 与参数校验 | 每个入参都要当不可信数据校验；不要在这里打印文件内容 |
| `electron/services/pdfService.ts` | 合并、图片转页、统一 A4、页面重建、拆分 | 用 pdf-lib；`unifyPageSize` 会把需要缩放/加边距的页重建为页面内容，改页面操作要同步 `pdf:apply-edits` 的语义 |
| `electron/services/office.ts` | DOCX/XLSX/PPTX → PDF | 优先 LibreOffice，找不到就用 mammoth/xlsx/JSZip 近似转换并回传 warning；三种格式共用 `BASE_CSS` 排版基线，改样式别只改其中一种 |
| `electron/services/htmlPdf.ts` | HTML → PDF（隐藏窗口 printToPDF） | 画布尺寸按 pt 传入，单位错会整体缩放 |
| `electron/services/print.ts` | 打印排版 HTML + 可见打印窗口 + 系统打印对话框 | 见下方“打印的坑” |
| `electron/services/temp.ts` | 会话临时目录、启动清扫、退出清理 | 崩溃残留靠 12 小时规则兜底 |
| `src/App.tsx` | 视图路由、脏状态、快捷键、全局拖放、Toast、打开文档并写入最近列表 | `openPdf` 返回 boolean；视图切换用 CSS 显隐，不卸载页面 |
| `src/components/HomeView.tsx` | Adobe 风格主页：左侧导航、推荐工具、能力卡、最近/星标列表（表格+网格）、使用指南弹窗 | 数据来自 `lib/recent.ts`，不要在组件里另存一份 localStorage |
| `src/lib/recent.ts` | 最近文件/星标/视图模式的 localStorage 持久化与相对时间格式化 | 只存路径元数据，最多 30 条；变更后派发 `RECENT_EVENT` 让主页刷新 |
| `src/components/OrganizeView.tsx` | 缩略图、重排、旋转、删除、复制、批量操作、提取、拆分、打印入口 | 所有页面操作先改内存列表，保存时一次性重写 PDF |
| `src/components/MergeView.tsx` | 合并/创建流程、列表排序、输出纸张设置、结果面板 | 输出走 `dialog:save-pdf`，不要自己拼路径 |
| `src/components/Icons.tsx` | 统一的线性 SVG 图标集（无第三方图标依赖） | 只加图标时改这里；保持 `stroke=currentColor`，不要写死颜色 |
| `src/styles.css` | 设计令牌（暖灰纸感 + 墨黑主按钮 + 朱砂强调色）与全部样式 | 类名是界面冒烟测试的钩子，改名先改 `scripts/ui-smoke.mjs` |
| `src/shared/pageFit.ts` | 统一纸张的缩放、居中、旋转定位、纸张方向解析 | 纯函数，改旋转锚点必须同步单测；`embedPage` 不读 `/Rotate` |
| `src/shared/*.ts` | 主/渲染共用的纯逻辑（可单测） | 新逻辑优先放这里，配 vitest 用例 |
| `tests/*.test.ts` | 文件类型、页码范围、页面操作（含批量）、EXIF、统一纸张几何 | 改这些逻辑必须同时更新测试 |

## 不变量（改动时别破坏）

1. `contextIsolation: true` + `sandbox: true` + `nodeIntegration: false`；渲染进程没有 `fs`/`path`/`ipcRenderer`。
2. 生产 CSP 为 `script-src 'self'`，由 `vite.config.ts` 的插件按 dev/prod 注入；加内联脚本会直接被打断。
3. 打开文件只允许 `pdf/png/jpg/jpeg` 或会话临时目录内文件，单文件上限 1.2 GB。
4. 页面操作必须落到真实 PDF（保存/另存为时重写），不要只改界面状态。
5. 未实现的 PDF 功能只写在 README「未实现」一节；首页「查看所有功能」弹窗只说明当前已实现的用法，界面不放可点击的假按钮。
6. 所有面向用户的文案为简体中文。

## 已知的坑（都已踩过并修好，别改回去）

- **esbuild 0.28 不支持 `build({ watch: true })`**：`scripts/dev.mjs` 用 `context()` + `context.watch()`。
- **打印窗口生命周期**：打印窗口关闭会触发 `window-all-closed`。自检模式（`--e2e`）跳过退出与临时目录清理；正常模式只在主窗口关闭时 `app.quit()`，否则会误删会话临时目录导致后续转换报 `ENOENT`。
- **Chromium 打印不支持命名 `@page`**：不能靠 `page: page-N` 做逐页尺寸，改成“统一纸张（取第一页尺寸）+ `.sheet` 写死宽高 + 高度减 0.4pt 防空白页”。
- **PDF.js worker 在 `file://` 下会被 CSP 拦**：改自定义 `app://bundle/` 协议，worker 与 cmap 正常。
- **字体与 cMap**：`public/cmaps`、`public/standard_fonts` 是从 `pdfjs-dist` 拷进来的静态资源，构建时进入 `dist/`；升级 pdfjs-dist 后要重新拷。
- **PowerShell 5.1 读无 BOM 的 UTF-8 脚本会乱码报错**：`scripts/make-icon.ps1` 请用 pwsh 7 跑。
- **内置转换的 HTML 必须带 CSP，但 CSP 不能把图片拦掉**：`office.ts` 的 `wrapHtml` 用 `default-src 'none'; img-src data:`，e2e 有专门用例守住“data: 图片仍能解码”；收紧 CSP 前先跑它。
- **手机照片的 EXIF 方向**：pdf-lib 不读 EXIF，方向 6/8 必须对调长宽并按旋转绘制（`pdfService.ts` 的 `drawImageOriented`），否则照片横躺。
- **打印是逐页转图片**：页数或图像总量过大（上限 300 页 / 约 120 MB）会先在渲染端拦下并提示分批打印，别把上限简单调大。
- **`embedPage` 不读页面 `/Rotate`**：统一 A4 重建页面时，先用 `displayedSize` 算出显示方向，再用 `orientedDraw` 补偿旋转；只改宽高会导致横页内容躺倒。`pageFit.test.ts` 用包围盒断言守住四个角度。
- **统一 A4 会重建页面内容**：只有尺寸/边距不匹配的页会被 `embedPage` 重建，这些页的链接、注释、表单域会丢；同尺寸且 0 边距的页直接 `copyPages` 保留原对象。别把这条快捷路径删掉。
- **编辑/合并禁止覆盖源文件**：`applyEdits` 与 `mergePdfs` 都会比较路径并返回中文错误，这是数据安全约束，不要为了方便去掉。
- **界面重构不能改测试钩子**：`ui-smoke.mjs` 依赖 `.doc-name`、`.thumb`、`.thumb-check`、`.thumb-rot`、`.dot-dirty`、`.page-canvas`、`.page-indicator input`、`.print-preview-page`、`.field-error`、`.modal-foot`、`.view-layer.is-hidden`、`.recent-row:not(.recent-row-head)`、`.recent-card`、`.view-toggle button[aria-label]`、`.help-body`，以及按钮文案「撤销 / 旋转 / 删除 / 旋转所选 / 删除所选 / 打印 / 生成打印预览 / 取消 / 知道了 / 查看所有功能 / 已添加星标」。换皮可以，改名或删文案要同步测试。
- **pdf.js 会 detach 传入的 ArrayBuffer**：`openPdf` 里 `readFile` 拿到 buffer 后，必须在交给 `openPdfDocument` 之前缓存 `buffer.byteLength`（最近列表大小用），渲染后 buffer 会被 transfer，byteLength 变 0。

## 打包

`npm run package`（`electron-builder --win nsis zip`，打包后自动清理中间文件）只产出两个交付物：

- `release/JustskrPDF-<版本>-安装包.exe`：NSIS 向导，可选目录、开始菜单与桌面快捷方式（`createDesktopShortcut: true`）。
- `release/JustskrPDF-<版本>-便携版.zip`：win-unpacked 的压缩包，根目录直接是 exe 与运行库，解压即用。

`win-unpacked/`、`*.blockmap`、`builder-debug.yml` 是构建中间产物，`package` 脚本末尾会自动删除；需要解包目录做开发调试时单独跑 `npm run package:dir`。不再产出 portable 单文件免安装 exe。

图标由 `scripts/make-icon.ps1` 生成（`build/icon.ico`）。exe 未签名，SmartScreen 会提示未知发布者。
验证打包产物：`npm run verify:release "<exe 路径>" <端口>`；ZIP 要先解压到目录再验证；安装包可用 `安装包.exe /S /D=<目录>` 静默安装后检查安装目录内 `JustskrPDF.exe` 与桌面 `.lnk`，再用目录里的 `Uninstall JustskrPDF.exe /S` 卸载。

**桌面快捷方式的坑**：electron-builder 26 的内置桌面快捷方式受页面变量控制，`/S` 静默安装时不会创建。已用 `build/installer.nsh` 的 `customInstall` 宏无条件 `CreateShortCut "$DESKTOP\JustskrPDF.lnk"`、`customUnInstall` 清理，并在 `nsis.include` 引入；改安装脚本时不要删掉这两个宏。验证桌面写入必须在非沙箱 shell 中执行（沙箱禁止写真实桌面，快捷方式会静默失败）。

打包环境注意：

- `package.json` 的 `build.publish` 固定为 `[]`，`package` 脚本带 `--publish never`，避免 electron-builder 尝试隐式发布（本软件没有自动更新服务）。
- 国内网络先设 `ELECTRON_MIRROR`、`ELECTRON_BUILDER_BINARIES_MIRROR`；若报 `unable to verify the first certificate`，加 `NODE_OPTIONS=--use-system-ca` 使用系统根证书。
- electron-builder 会重建 `release/win-unpacked/`（打包脚本结束时自动删除）；旧版本交付文件不会被自动删除，发版前自行清理 `release/`。`release/*.blockmap` 只用于增量更新，本软件无自动更新，已由脚本自动清理。

## 建议的下一步

- 打印只支持统一纸张尺寸（取第一页），混合尺寸文档会被缩放到首页尺寸；若先“统一 A4”再打印可规避。
- Office 内置转换是可用级，复杂版式依赖 LibreOffice。
- 未做：加密/解密、批注签名、OCR、压缩、水印、裁剪、文本编辑、表单、多标签页。


