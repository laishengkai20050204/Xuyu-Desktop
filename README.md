# 絮语桌面端（Xuyu Desktop · Windows）

基于 **Tauri 2 + React 19 + TypeScript + Tailwind CSS** 构建的极简多引擎 AI 智能体 Windows 桌面工作台，完整复刻 `Xuyu-iOS` 的**曜石黑白灰（Obsidian & Ivory Monochrome）**设计语言与全量 `/v2/*` 后端能力。

## 完整功能列表

- **视觉与壳层**：精确对齐 `Xuyu-iOS` 双主题色板与双切角建筑 `L` 徽标呼吸动效；Windows 无边框自定义标题栏、原生完成通知、文件保存对话框、Rust `tauri-plugin-http` 直连后端（零 CORS）、`xuyu://` 深链回跳。
- **三栏桌面工作台**：
  - **左栏**（`Ctrl+B`）：新建对话（`Ctrl+N`）、项目空间管理与筛选、对话归入项目、置顶/重命名/删除、常驻工件入口。
  - **中栏**：登录/邀请码注册/令牌登录、ETag 增量轮询对话流、可折叠执行轨迹、Markdown / 代码高亮 / KaTeX 公式、拖拽与粘贴上传、**语音录音转写**、**引用常驻工件**、模型与思考深度切换、编辑重发及排队立即发送/撤回。
  - **右栏**（可拖拽调宽）：**画布预览**（HTML/SVG 工件、活文档、SDUI 卡片、图片/PDF/文本）、**工作区文件**、**临时对话（SideChat）**、**子代理实时监控**、**内置云浏览器**（多标签、点击、滚轮、文字输入、快捷键）。
- **交互式工件与卡片**：
  - 内联 HTML/SVG 沙箱 `iframe`，完整注入 `window.xuyu` 桥接协议与 `--xuyu-*` 主题变量，无刷新切换深浅色。
  - **SDUI 声明式原生界面**：完整支持布局、指标、KV、徽标、进度条、SVG 折线/柱状/面积图、条件显隐、开关/选择/滑块/输入与动作按钮。
  - **絮语活文档（LiveDoc）**：按段阅读、轻编辑、添加/删除批注、一键提交给 AI 原地修订，支持导出 **Word（`.docx`）/ PDF / Markdown**。
- **全量设置中心（9 大模块）**：账号与连接、外观与系统提示词、常驻工件（含重命名/备注）、长期记忆（开关/检索/编辑/从对话提炼）、技能库（Skills 查看与自定义）、MCP 服务（增删改/JSON 导入/测试/OAuth 2.1 与 `xuyu://` 自动回跳）、定时任务（CRUD/立即运行/执行记录）、用量与额度（KPI/周额度/柱状图/管理员上限）、消息推送（Bark 测试与配置）。
- **全局命令面板**（`Ctrl+K`）：云端跨对话全文检索与全部模块直达。

## 自动构建 Windows 安装包

每次推送到 `main` 分支，GitHub Actions（`windows-latest`）会自动编译并发布 NSIS 安装包 `Xuyu-Setup-0.1.<build>.exe` 到 [Releases](../../releases)。

## 本地开发

```bash
npm install
npm run dev        # 前端预览
npm run tauri dev  # Tauri 桌面端调试（需 Rust + WebView2 环境）
```

> 代码和仓库中不包含任何密钥或访问令牌；所有认证信息仅保存在本地。
