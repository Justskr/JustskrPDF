# JustskrPDF

面向 Windows 10/11 的简体中文桌面 PDF 工作台，当前版本 **v1.0.0**。只做四件真正可用的事：**把多种文件合并/转换成 PDF、组织 PDF 页面、阅读预览、打印**。所有文件都在本机处理，不上传、不联网。

- 技术栈：Electron 45 + React 19 + TypeScript 5.9 + Vite 8，渲染用 PDF.js 4.10，写入用 pdf-lib
- 打包方式：Vite 构建渲染进程，esbuild 把主进程/preload 打成 CommonJS
- 界面：单窗口、三块工作区（首页 / 创建·合并 / 页面整理），全中文

## 快速开始

环境要求：Windows 10/11、Node.js ≥ 22.12（推荐使用 Node 22 LTS）、npm ≥ 10。锁定的 Electron 依赖要求 Node.js ≥ 22.12。

```powershell
npm install          # 安装依赖
npm run dev          # 开发模式（Vite 热更新 + Electron 自动启动）
npm run build        # 生产构建：dist/（渲染进程）+ dist-electron/（主进程、preload）
npm start            # 构建后直接启动应用
npm test             # 单元测试（vitest，34 项）
npm run typecheck    # 两套 tsconfig 的类型检查
npm run e2e          # Electron 内置自检：18 项，真实读写 PDF、转 Office、打印排版
npm run build; npm run smoke   # 界面冒烟测试（CDP 驱动真实窗口，13 项，截图存 smoke-artifacts/）
npm run package      # 打包出可直接双击运行的 exe（见下节）
```

## 分发与安装（已打包 v1.0.0）

`npm run package` 会在 `release/` 下产出以下文件，全部为 64 位 Windows 版本：

### 方式一：EXE 安装包（推荐普通用户）

`release\JustskrPDF-1.0.0-安装包.exe`（约 140 MB）

- 标准 NSIS 安装向导，可选择安装目录（默认 `%LOCALAPPDATA%\Programs\JustskrPDF`，免管理员权限）。
- 安装结束后**自动在桌面和开始菜单创建「JustskrPDF」快捷方式**，已通过静默安装实测验证（`/S` 安装也会创建）。
- 安装目录内即完整的解包版程序：`JustskrPDF.exe` 与 `resources\`、运行库等全部文件都在目录中，可直接进入目录双击 exe 运行。
- 「添加/删除程序」中可卸载；卸载会删除安装目录与桌面快捷方式（用户数据默认保留，可手动删除 `%APPDATA%\justskrpdf`）。

### 方式二：ZIP 便携版（免安装）

`release\JustskrPDF-1.0.0-便携版.zip`（约 184 MB）

- 解压到任意位置（如 U 盘、任意文件夹），进入解压后的目录双击 `JustskrPDF.exe` 即可使用，不写注册表、不需要管理员权限。
- ZIP 根目录就是程序文件（`JustskrPDF.exe` + `resources\` 等），没有多余的外层文件夹；已实测解压后 0.5 秒启动并正常渲染 PDF。
- 拷贝时必须保留整个解压目录，不能只拷 exe。

打包后 `release/` 只保留两个交付文件：

1. `JustskrPDF-1.0.0-安装包.exe`
2. `JustskrPDF-1.0.0-便携版.zip`

`npm run package` 构建过程中产生的 `win-unpacked/`、`*.blockmap`、`builder-debug.yml` 会在打包结束后自动清理；本地开发需要解包目录可运行 `npm run package:dir`。

### 源码与 Release

- 源码仓库：<https://github.com/Justskr/JustskrPDF>（公开，`main` 分支）。
- 版本发布页：<https://github.com/Justskr/JustskrPDF/releases/tag/v1.0.0>，附件为 `JustskrPDF-1.0.0-Setup.exe`（安装包）与 `JustskrPDF-1.0.0-Portable.zip`（便携版），另附 `SHA256SUMS.txt`。
- GitHub 会剥离 Release 附件名中的非 ASCII 字符，因此线上附件使用英文文件名；本机构建产物仍保留中文文件名，二者内容完全一致（SHA256 相同）。`release/` 目录被 `.gitignore` 忽略，安装包不进入 git 历史，只通过 Release 分发。

安装包与 exe 未做代码签名，Windows SmartScreen 可能提示“未知发布者”，点“更多信息 → 仍要运行”即可；杀毒软件误报同理。需要消除提示就得购买代码签名证书，在 `build.win.certificateFile` 配置。

首次安装若 Electron 二进制下载失败，可设置镜像后重跑安装：

```powershell
$env:ELECTRON_MIRROR = "https://npmmirror.com/mirrors/electron/"
node node_modules/electron/install.js
```

## 目录结构

```
JustskrPDF/
├─ electron/                   主进程（Node 侧，拥有全部文件系统与系统能力）
│  ├─ main.ts                  窗口、app:// 协议、菜单、未保存拦截、命令行打开 PDF
│  ├─ preload.ts               contextBridge 白名单 API（渲染进程只能看到这些）
│  ├─ ipc.ts                   IPC 入口：参数校验、路径校验、错误归一
│  ├─ e2e.ts                   `--e2e` 自检用例（15 项）
│  └─ services/
│     ├─ temp.ts               会话临时目录、启动清扫、退出清理
│     ├─ pdfService.ts         合并 / 图片转页 / 页面重排重建 / 拆分
│     ├─ office.ts             DOCX/XLSX/PPTX → PDF（LibreOffice 或内置近似转换）
│     ├─ htmlPdf.ts            HTML → PDF（printToPDF）
│     └─ print.ts              打印排版 HTML、可见打印窗口、系统打印对话框
├─ src/                        渲染进程（React，无 Node 权限）
│  ├─ App.tsx                  主导航、脏状态、全局快捷键、进度与提示
│  ├─ components/              TopBar / HomeView / MergeView / OrganizeView / PrintDialog / Modal / Icons
│  ├─ lib/pdf.ts               PDF.js 渲染与缩略图
│  ├─ lib/api.ts               preload API 的薄封装
│  ├─ lib/recent.ts            首页最近/星标文件的本地持久化（localStorage）
│  ├─ shared/                  主进程与渲染进程共用的纯逻辑（可单测）
│  │  ├─ fileTypes.ts          扩展名识别、文件头嗅探、旧格式建议
│  │  ├─ exif.ts               JPEG 的 EXIF 方向标记解析（照片转正）
│  │  ├─ pageRange.ts          页码范围解析与校验
│  │  ├─ pageOps.ts            页面移动、删除、旋转、复制、提取、批量操作
│  │  └─ pageFit.ts            统一纸张时的缩放、居中与旋转定位计算
│  └─ styles.css               全部样式（浅色、紧凑、类桌面工具）
├─ tests/                      vitest 单元测试（fileTypes / pageRange / pageOps / exif / pageFit）
├─ scripts/
│  ├─ dev.mjs                  开发：esbuild watch + Vite server + 启动 Electron
│  ├─ build.mjs                构建：vite build + esbuild 打包主进程
│  ├─ ui-smoke.mjs             界面冒烟：CDP 驱动真实窗口并截图
│  ├─ make-icon.ps1            生成 build/icon.ico 与 icon.png（PowerShell + GDI+）
│  └─ verify-release.mjs       用 release 里的 exe 启动并验证渲染，截图留证
├─ build/                      打包资源：icon.ico、icon.png、installer.nsh（桌面快捷方式钩子）
├─ release/                    最终产物：安装包 exe 与便携版 zip（构建中间目录自动清理）
├─ public/                     PDF.js 的 cmaps/（169 个）与 standard_fonts/（16 个）
├─ vite.config.ts              含 CSP 注入插件（开发/生产两套策略）
└─ package.json
```

## 已实现功能

### 0. 主页（Adobe Acrobat 风格布局）

- 左侧导航：最近、已添加星标、其他位置（我的计算机 / 创建合并）与本机隐私提示。
- 「为您推荐的工具」四列卡片：创建 PDF、合并文件、页面整理、打开 PDF；无文档时页面整理会禁用并提示。
- 右侧能力卡根据是否检测到 LibreOffice 显示高保真 / 内置转换说明；「查看所有功能」打开使用指南弹窗（三步工作流、支持格式、隐私说明）。
- 「最近」表格（名称 / 位置 / 打开时间 / 大小）与网格视图可切换并记忆；支持星标、多选后从列表移除、清空列表、在文件夹中显示、点击直接重新打开。记录只存路径等元数据到 localStorage，最多 30 条；源文件被删除时点击会提示并自动移除该条。

### 1. 合并 / 创建 PDF

- 顶部“创建 / 合并”页支持按钮选择、多选、重复添加同一文件、拖放添加；也支持从资源管理器把文件拖进窗口。
- 列表显示文件名、类型徽标、大小与不可用原因，可拖动手柄排序或点 ↑↓ 微调、单个移除、清空。
- 输出前可选「输出纸张」：保留各来源原始尺寸，或把 PDF、图片、Word / Excel / PPT 全部统一到 A4；统一 A4 时可指定方向（纵向 / 横向 / 跟随第一页）与页边距（0–30 mm）。同一份文档里的每一页尺寸、版心完全一致，适合打印与装订。
- 支持格式与真实处理方式：

  | 类型 | 处理方式 |
  | --- | --- |
  | PDF | 按列表顺序合并页面，默认保留页面尺寸与旋转；选择统一 A4 时按显示方向等比缩放到 A4 并居中 |
  | PNG / JPG / JPEG | 按 96 DPI 折算尺寸嵌入（尽量保留清晰度），读取 JPEG 的 EXIF 方向标记并自动转正（手机竖拍的横躺照片不会再横着出页）；同样跟随「输出纸张」统一 A4 |
  | DOCX | LibreOffice 转 PDF；没有 LibreOffice 时 mammoth 提取结构 → HTML → `printToPDF`，并提示“近似转换” |
  | XLSX | LibreOffice 转 PDF；否则 SheetJS 展开为 A4 横向表格页（按内容估算列宽） |
  | PPTX | LibreOffice 转 PDF；否则解析 slide XML 的文字与图片，按 16:9（13.333×7.5 in）排版 |

- 保存时弹出真实的系统“另存为”对话框；成功后给出提示，并可“打开文件 / 打开所在文件夹 / 继续整理这个 PDF”。
- 失败可解释：损坏 PDF 报“文件已损坏或不是有效的 PDF”，加密 PDF 报“需要先解除密码保护”，旧格式（.doc/.xls/.ppt）提示先另存为新格式，Office 转换失败会说明原因与降级路径。

### 2. 页面整理

- 缩略图导航栏：点击跳页、勾选多页、拖到任意间隙重排（真实写入 PDF）、显示旋转角与页码。
- 页面操作全部写回真实 PDF：旋转当前页（90° 递增）、复制当前页、删除当前页（最后一页禁止删除并提示）、勾选多页后批量旋转或批量删除、提取为新 PDF、按页拆分为多个单页文件。
- 撤销 / 重做（Ctrl+Z / Ctrl+Shift+Z）覆盖删除、旋转、复制、排序等操作。
- 保存：默认“另存为”避免覆盖原文件；标题栏与文档条显示“● 未保存”，关闭窗口时弹窗确认“继续编辑 / 放弃修改并关闭”。

### 3. 阅读与预览

- PDF.js 渲染，支持上一页 / 下一页 / 页码输入跳转、缩放（25%–400%）、适合页面、适合宽度。
- 大文件先出“正在解析”状态再渲染，主进程读取有 1.2 GB 上限并给出明确提示；渲染失败（受损页）不会让界面卡死。
- 命令行传入 PDF 路径或系统“打开方式”关联的 PDF，启动后自动打开（已验证）。

### 4. 打印

- 应用内打印对话框：全部页面 / 当前页 / 自定义页码范围（如 `1-3,5`），实时校验（越界、倒序、非法字符、空输入都会给出中文提示）。
- 先生成应用内预览（按所选页面渲染成缩略预览图，标注每页实际毫米尺寸），确认后再打开 Windows 系统打印对话框；打印机、纸张、单双面、份数等选项由系统提供，应用不虚构。
- 打印时按页面原始尺寸生成排版（统一纸张取第一页尺寸，尺寸不同的页会按该纸张等比排版），`printBackground` 打开；取消、失败、超时（5 分钟）都有中文提示。
- 单次打印上限 300 页、页面图像总量上限约 120 MB：打印是逐页渲染成图再交给 Chromium，超过上限会提示“请分批打印”，而不是让内存被撑爆后再崩溃。

### 界面与状态反馈

空列表、加载、转换中（带进度与当前文件名）、成功、失败、未保存、Office 近似转换等状态在界面上都有对应文案；未实现的功能不放可点击的假按钮（规划见本文档末尾）。

## 未实现（明确留给后续版本）

PDF 加密/解密与权限、批注与手写签名、OCR 文字识别、PDF 压缩、批量水印、页面裁剪、文本编辑与重排、表单填写、多文档标签页。这些功能界面上没有对应入口；主页「查看所有功能」弹窗只说明当前已实现的用法。

## 安全与工程要点

- `contextIsolation: true`、`nodeIntegration: false`、`sandbox: true`、`webSecurity: true`；渲染进程拿不到 `fs`、`path`、`ipcRenderer`，只有 preload 暴露的固定方法。
- IPC 全部走白名单通道，主进程逐个校验参数：路径必须是绝对路径、读取只允许 `pdf/png/jpg/jpeg` 或本会话临时目录内的文件、大小上限 1.2 GB、页码范围按文档实际页数校验。
- 生产环境不用 `file://`，而是注册受控自定义协议 `app://bundle/`（含 MIME 映射与路径越界防护），因此 PDF.js worker、cmap 字体和 CSP 都能正常工作；生产 CSP 为 `script-src 'self'`，开发环境才放行 Vite 的 HMR。
- 全程离线：不发起任何网络请求，不上传文件；日志只输出阶段与错误类型，不打印文件内容。
- 临时文件：每次运行一个会话目录（`%TEMP%\JustskrPDF\s-<pid>-<时间戳>`），启动时清扫 12 小时前的遗留目录，退出时删除本次目录；打印用的临时目录 60 秒后清理。

## 测试与验证结果

| 命令 | 覆盖内容 | 最近结果 |
| --- | --- | --- |
| `npm run typecheck` | 渲染进程 + 主进程两套 tsconfig | 通过（exit 0） |
| `npm test` | 文件类型判断、文件头嗅探、页码范围校验、页面操作（含批量旋转/删除）、EXIF 方向解析、统一纸张的缩放/居中/旋转定位 | 34/34 通过 |
| `npm run e2e` | 真实读写：合并顺序与尺寸、统一 A4 后所有来源尺寸一致、保留原尺寸、旋转页按显示方向缩放、覆盖源文件拦截、损坏 PDF、图片转页、EXIF 转正、页面重排/旋转/复制、按页拆分、打印排版 HTML、混合尺寸不产生空白页、DOCX/PPTX/XLSX 内置转换（长内容跨页、多表多页、无空白页）、CSP 放行内嵌图片、失效图片不拖慢加载、打印预览临时 PDF | 18/18 通过 |
| `npm run smoke` | 真实窗口：自动打开 PDF、PDF.js 绘制、缩略图跳页、旋转、删除+撤销、勾选后批量旋转/删除、非法页码提示、打印预览两页、首页最近列表与大小、网格/星标/使用指南、页面切换、控制台无异常 | 13/13 通过 |
| `npm run verify:release <exe> <port>` | 用打包后的 exe 启动、自动打开 PDF、PDF.js 渲染、缩略图 | 安装包目录内 exe 与 ZIP 解压版均通过 |

`npm run smoke` 会在 `smoke-artifacts/` 留下截图（首页列表、首页网格、星标筛选、使用指南、合并页、页面整理、勾选批量操作、非法页码、打印预览），并额外用系统窗口 API 抓取过一次 Windows 原生打印对话框，确认打印机列表、方向、份数、页数等由系统提供。

### 验收场景对照

| 场景 | 结果 |
| --- | --- |
| 添加两个以上 PDF，调整顺序后合并 | e2e 用 3 个 PDF 验证页序与页面尺寸；界面提供拖拽排序与 ↑↓ 微调 |
| 添加图片生成可打开的 PDF | e2e 用真实 PNG（含透明通道）验证页面尺寸与可再次解析 |
| 打开 PDF，删除/旋转后另存，重新打开确认 | e2e 校验保存后的页数、旋转角与页面尺寸；smoke 走通界面上的旋转、删除、撤销 |
| 输入有效页码范围进入打印流程 | smoke 走通“打印 → 1-2 → 生成打印预览 → 系统打印对话框”，并抓图确认原生对话框出现 |
| 输入无效页码或遇到不支持文件时提示 | 单测覆盖各类非法范围；smoke 验证 `99` 提示“超出范围，当前文档共 3 页”；合并时损坏文件与 `.doc` 等旧格式有专门错误文案 |

## 开发过程中发现并修复的问题

1. **esbuild 0.28 不支持 `build({ watch: true })`** —— 开发脚本改为 `context()` + `context.watch()`，否则 `npm run dev` 直接抛错。
2. **隐藏打印窗口销毁触发 `window-all-closed` → `app.quit()` → 会话临时目录被删** —— 导致后续 DOCX 转换报 `ENOENT`、打印预览报“文件不存在”。修复：自检模式跳过退出与清理；正常模式下只有主窗口关闭才退出应用，打印窗口不参与生命周期判断。
3. **Chromium 打印不支持命名 `@page`（`page: page-N`）实现逐页不同尺寸** —— 实测全部输出 A4。改为统一纸张（取第一页尺寸）并在 `.sheet` 上写死宽高，同时把高度减 0.4pt 避免产生空白页，并新增“混合尺寸不产生空白页”用例回归。
4. **图片页方向断言错误** —— 早期横图在“自动”模式下会单独输出 A4 横向（842×595），断言写成 595×842 导致失败。现在统一 A4 变为“跟随第一页方向”，e2e 断言整本混合来源的页面尺寸一致（595×842）。
5. **生产环境用 `file://` 加载时 PDF.js worker 与 CSP 冲突** —— 改为自定义 `app://` 协议并对每个请求做路径越界检查，worker 与 cmap 恢复正常。
6. **`fs:read-file` 返回大文件时内存翻倍** —— 限制单文件 1.2 GB 并在渲染端提前提示，避免无响应。
7. **界面冒烟脚本早期用 `Page.captureScreenshot` 抓真实窗口时出现按钮“重影”** —— 放大截取与二次截图确认是截图合成伪影，不是界面问题；随后改用系统 `PrintWindow` 抓系统对话框做证据。
8. **内置 PPTX 转换会静默丢内容**（外部改进版发现）—— 原实现每页最多取 3 张关联图片、并把幻灯片写死为固定高度 `overflow: hidden`，多图或长文字会被裁掉。改为取全部图片、把 `.slide` 改为 `min-height`，长内容自然跨页；同时新增“长内容跨页”“多张短幻灯片不产生空白页”两条回归。
9. **HTML 转 PDF 时，已加载失败的图片会拖到超时**（外部改进版发现）—— `waitForAssets` 改为 `img.complete` 即视为结束并清理计时器；回归用例把等待时间从超时压到约 130 ms。
10. **Office 近似转换需要明确的范围提示**（外部改进版提出）—— 合并页在含 Office 文件时提示“版式会被重排”，能力探测期间显示“检测中…”，避免用户以为会得到与原件一致的版面；选择“统一 A4”时说明转换后的页面会一起缩放到 A4。
11. **给内置转换的 HTML 加 CSP 后，`data:` 内嵌图片可能被一起拦掉** —— 加 `img-src data:` 并补一条 e2e：用真实 PNG 生成 data URI、走 `wrapHtml` + `printToPDF` 链路，断言图片解码尺寸不变，防止以后收紧 CSP 时静默丢图。
12. **手机照片横躺** —— pdf-lib 的 `embedJpg` 不读 EXIF，方向标记为 6/8 的照片会横着出页。新增 `src/shared/exif.ts`（只解析方向字段）与旋转绘制逻辑，页面尺寸按转正后计算；单测覆盖两种字节序与截断段，e2e 用真实 JPEG 验证 180×90 → 90×180。
13. **不同来源合并后页面尺寸/版心不统一** —— PDF 保留原始尺寸、Excel 是 A4 横向、PPT 是 16:9，混排后每页大小都不一样，打印和装订都别扭。新增「输出纸张」设置：选择统一 A4 后，PDF、图片、Office 全部按显示方向等比缩放到同一纸张并共用页边距；已是目标尺寸的页面直接复制以保留链接与注释。旋转页面的定位由 `src/shared/pageFit.ts` 统一计算（`embedPage` 不读 `/Rotate`，必须先按显示尺寸缩放再补偿旋转），e2e 验证六页混合来源全部输出 595×842。
14. **Office 内置转换各写一套样式** —— DOCX、XLSX、PPTX 原来分别定义字体、字号、表格边框，同一批文件转出来观感割裂。抽出共用排版基线（字体栈、标题层级、表头底色、斑马纹、表格边框），XLSX 再按内容估算列宽，三种格式的正文与表格风格保持一致。
15. **保存/合并可能静默覆盖源文件** —— 编辑后若在“另存为”里选中原文件，或合并输出指向已添加的源文件，会直接覆盖原稿。两者现在都会返回明确错误，e2e 增加拦截用例。

## 依赖与能力边界

- `pdf-lib`：只负责写（合并、复制页、旋转、拆分），**不能渲染，不支持加密 PDF 解密**。
- `pdfjs-dist`：只负责读与渲染；扫描件没有文字层，所以没有 OCR 能力。
- `mammoth`：只处理 `.docx` 的段落/表格/内嵌图片，不还原页眉页脚、分栏、文本框等复杂版式，因此标为“近似转换”。
- `xlsx`（SheetJS）：读取 `.xlsx/.xls` 单元格，转成 HTML 表格后再排版，宽表会被缩放，不做打印区域计算。
- PPTX：内置转换只近似提取文字和部分关联图片，不保留原始顺序、位置与样式；长内容可能跨页，图表、动画等可能丢失。建议安装 LibreOffice 后重新转换并检查结果，LibreOffice 也不能保证完全一致。
- 打印机相关选项完全交给 Windows 打印对话框；系统没有安装打印机时对话框会提示，应用只负责把错误如实显示出来。

## 已知限制

- 加密 PDF 只能提示“先解除密码”，不做解密。
- 超大页面（单边 > 14000 pt）会被等比缩小，避免写出非法 PDF。
- 统一 A4 时，需要缩放或加边距的页面会被重建为页面内容：这些页面上的链接、注释、表单域不会保留；原本就是目标尺寸且边距为 0 的页面直接复制，不受影响。大文件统一 A4 会比“保留原尺寸”更耗时、更占内存。
- Office 内置转换是“能用”级别，复杂版式请安装 LibreOffice 后重试。
- exe 未做代码签名，SmartScreen 会提示“未知发布者”；ZIP 便携版解压后即可运行（实测启动约 0.5 秒），不要只拷贝单个 exe。

