# Colin Markdown

> 本地 Markdown **文件夹**预览器 —— 左侧文件树，点击即预览，jade 浅绿阅读风格。
> Windows 桌面应用（Electron），独立窗口，可接管 `.md` 双击、右键文件夹、拖拽打开。

> **风格说明**：界面排版与配色参考了本地阅读器 MDView 3.10.0 的 jade 主题；本项目为独立实现，未包含 MDView 的任何代码、图标或美术素材，与 MDView 作者无关。

## 功能

- **文件夹浏览**：左侧文件树（折叠 / 展开、按文件名筛选 `/`）、记住上次阅读文件与展开状态；`[` / `]` 上一个 / 下一个文件
- **文档大纲**：当前文档标题目录，滚动联动高亮，点击跳转
- **jade 阅读排版**：页面 `#F3F6F5`、主色 `#1A6E61`、白色圆角卡片；代码块带语言标签 + 复制按钮；表格 / 引用 / 任务列表 / 脚注；深浅色切换
- **Markdown 增强**：KaTeX 数学公式（`$...$` / `$$...$$` / `\(...\)` / `\[...\]`）、Mermaid 图表、highlight.js 代码高亮
- **文档内跳转**：相对链接 / 锚点在预览器内跳转；相对路径图片直接显示
- **自动刷新**：文件被外部修改后自动重载（保持滚动位置）
- **桌面集成**：双击 `.md` 默认用本软件打开（定位到所在文件夹并预览该文件）；右键文件夹「用 Colin Markdown 打开」；桌面快捷方式；拖拽文件 / 文件夹到 exe、快捷方式或窗口
- **可选**：顶栏「用 MDView 打开」把当前文件交给本机安装的 MDView；不装则自动隐藏

## 下载与使用

**方式一：Release 便携版**（推荐给普通用户）

到仓库 Releases 下载 `ColinMarkdown.exe`（Windows 10/11 x64 单文件便携版），双击即可。
> 便携版每次启动会自解压，首次约 8 秒。

**方式二：目录版（启动约 2 秒）**

```bat
npm install
npm run pack          :: 产物在 dist\win-unpacked\ColinMarkdown.exe
```

把整个 `win-unpacked` 文件夹放到任意位置，运行一次 `ColinMarkdown.exe` 即可：

- 桌面自动创建 `Colin Markdown` 快捷方式
- `.md` 默认打开方式指向本软件（首次启动会清一次 `.md` 的 `UserChoice`，并把打开方式 MRU 排到第一；之后尊重你在系统里的更改）
- 右键文件夹出现「用 Colin Markdown 打开」（Windows 11 在「显示更多选项」里）
- 移动文件夹后运行一次 exe，会自动修正关联与快捷方式

**方式三：命令行（浏览器打开）**

```bat
node server.js "D:\你的\文档目录"
node server.js "D:\你的\文档目录\README.md" --no-open
```

## 系统集成与卸载

桌面版启动时自动写入（仅当前用户 HKCU）：

| 项目 | 注册表位置 |
| --- | --- |
| `.md` 默认打开方式 | `HKCU\Software\Classes\.md` → `ColinMarkdown.md`；`HKCU\Software\Classes\ColinMarkdown.md\shell\open\command` → `"exe" "%1"` |
| 右键文件夹 | `HKCU\Software\Classes\Directory\shell\ColinMarkdown` → `"exe" "%1"` |
| `.md` 打开方式 MRU | `HKCU\Software\Microsoft\Windows\CurrentVersion\Explorer\FileExts\.md\OpenWithList` 把本程序排到 MRU 第一 |
| 桌面快捷方式 | `%USERPROFILE%\Desktop\Colin Markdown.lnk` |

**还原 / 卸载**：

```bat
reg delete "HKCU\Software\Classes\.md" /f
reg delete "HKCU\Software\Classes\ColinMarkdown.md" /f
reg delete "HKCU\Software\Classes\Directory\shell\ColinMarkdown" /f
del "%USERPROFILE%\Desktop\Colin Markdown.lnk"
```

若之后 Windows 再次询问默认应用或仍走旧程序：右键任意 `.md` → 打开方式 → 选择其他应用 → 选 `ColinMarkdown` → 始终使用。

## 快捷键

| 按键 | 作用 |
| --- | --- |
| `[` / `]` | 上一个 / 下一个文件 |
| `/` | 聚焦文件筛选框（回车打开第一个匹配） |
| `Ctrl+O` | 打开其他文件夹（桌面版） |
| `Esc` | 清空筛选 / 取消拖拽提示 |

## 开发

```bat
npm install
npm run start      :: 命令行版（Node）
npm run electron   :: 桌面版（开发模式）
npm run pack       :: 打包目录版
npm run dist       :: 打包单文件便携版（dist\ColinMarkdown.exe）
```

目录结构：

```
app-server.js        本地 HTTP 服务（文件树 / 文件读取 / 图片资源）
server.js            命令行入口
electron/main.js     桌面主进程：窗口、多窗口、第二个实例、拖拽、系统集成
electron/preload.js  拖拽与对话框桥
public/              前端（index.html / app.js / app.css）
```

依赖安装慢时可使用镜像：
`ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/`、`ELECTRON_BUILDER_BINARIES_MIRROR=https://npmmirror.com/mirrors/electron-builder-binaries/`，npm registry 可用 `https://registry.npmmirror.com`。

## 许可

[MIT](./LICENSE)。第三方组件与许可见 [THIRD-PARTY-NOTICES.md](./THIRD-PARTY-NOTICES.md)。
