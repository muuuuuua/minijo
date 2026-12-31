# jo仔 (MiniJo)

一款低内存、跨平台（macOS & Windows）的桌面陪伴应用，基于 **Tauri v2 + React/TypeScript + Rust** 构建。

## 核心特性

- **极低内存跨平台**：复用系统原生 WebView（macOS WKWebView / Windows WebView2），支持透明无边框置顶窗、非焦点直接拖动（`acceptFirstMouse`）、左右/向上拖拽实时触发专属动作、系统原生右键菜单与托盘控制。
- **多物种专属动作库**：支持 **🐱 猫咪 / 🐶 狗狗 / 👶 萌娃小朋友**，按物种独立定制动作，区分长期持续动作、短期互动与拖拽循环，并通过有向图状态机自然衔接。
- **本机 AI 精灵表孵化 + 发丝级透明抠图**：支持复用本机已登录的 `codex` / `agy`（免填 API Key）按动作自适应生成 4 / 6 / 8 帧透明动画精灵表，配合 macOS Apple Vision + 边界漫水填充与全局并集包围盒对齐，无白边、无忽大忽小、无左右横移。
- **手机扫码传图 & 宠物包导入导出**：内置 Rust 零依赖局域网临时传图服务，同一 Wi-Fi 下手机扫码即可传图；支持将宠物连同全部本地素材一键导出/导入 `.zip` 便携包。
- **外部视频 / GIF 一键导入**：每个动作提供可复制的绿幕视频 Prompt（适配可灵 / 即梦 / 海螺 / Veo 等），导入外部视频后自动通过本地 `ffmpeg` 转为轻量透明动态 WebP/GIF。

## 构建与运行

### macOS / Linux

```bash
# 开发模式运行
./build.sh dev

# 打包 macOS (.app / .dmg) 或 Windows (.msi / .exe)
./build.sh

# 清理构建产物
./build.sh clean
```

### Windows

```powershell
# 开发模式运行（CMD / PowerShell 均适用）
.\build.bat dev

# 打包 Windows 安装包 (.msi / .exe)
.\build.bat

# 清理构建产物
.\build.bat clean
```

> 也可直接使用 PowerShell 脚本：`.\build.ps1 [build|dev|clean]`。Windows 编译需已安装 Node.js、pnpm、Rust（MSVC 工具链）及 Visual Studio C++ Build Tools。
