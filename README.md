# 絮语桌面端（Xuyu Desktop · Windows）

基于 **Tauri 2 + React 19 + TypeScript + Tailwind CSS** 构建的极简多引擎 AI 智能体 Windows 桌面工作台，完整复刻 `Xuyu-iOS` 的**曜石黑白灰（Obsidian & Ivory Monochrome）**设计语言，直连絮语后端 `/v2/*` 接口实现多端实时云同步。

## 主要特性

- **原汁原味的视觉语言**：精确复用 `Xuyu-iOS` 色板、双切角建筑 `L` 徽标呼吸动效与浅色纸白 / 深邃曜石双主题。
- **原生 Windows 体验**：无边框自定义标题栏、原生完成通知、文件保存对话框、通过 Rust `tauri-plugin-http` 直连后端（零 CORS 问题）、注册 `xuyu://` 协议。
- **三栏桌面工作台**：
  - 左侧可折叠导航栏（置顶 / 日期分组、项目筛选、快速重命名/删除、常驻工件入口）
  - 中间阅读式对话画布（ETag 增量轮询、执行轨迹折叠、Markdown / 代码高亮 / KaTeX 公式、拖拽与粘贴上传、排队立即发送与撤回、编辑重发）
  - 右侧可拖拽调宽工作台（**画布预览** / **工作区文件** / **临时对话 SideChat**）
- **交互式工件兼容**：内嵌沙箱 `iframe` 完整注入 `window.xuyu` 桥接协议与 `--xuyu-*` 主题变量，实时双向状态同步与提交。
- **快捷效率**：`Ctrl+K` 云端全局搜索命令面板、`Ctrl+N` 新建对话、`Ctrl+B` 收起/展开侧边栏。

## 自动构建 Windows 安装包

每次推送到 `main` 分支，GitHub Actions（`windows-latest`）会自动编译并发布 NSIS 安装包 `Xuyu-Setup-0.1.<build>.exe` 到 [Releases](../../releases)。

## 本地开发

```bash
npm install
npm run dev        # 前端预览
npm run tauri dev  # Tauri 桌面端调试（需 Rust + WebView2 环境）
```

> 代码和仓库中不包含任何密钥或访问令牌；所有认证信息仅保存在本地。
