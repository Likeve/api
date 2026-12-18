# ChentoAI

原 RelayKit，原生 macOS SwiftUI AI 工作空间客户端。当前版本 **0.4.0**。

## 运行与构建

- 双击 `启动服务.command` 启动本机服务与管理后台。
- 双击上一级目录的 `ChentoAI.app`，或安装 `ChentoAI-0.4.0.dmg`。
- 执行 `./build.command` 重新生成应用与 DMG。需要 macOS 命令行开发工具；服务需要 Node.js 22.13+。

## 界面

白色工作区搭配纯黑侧栏。登录、注册和激活工作空间的主按钮，以及侧栏选中项的圆点使用蓝色；额度进度、重点文字和其余按钮沿用黑白配色。

界面布局沿用现有版本，图形使用 SwiftUI、SF Symbols；应用图标和界面品牌标志使用 Assets/chentoai.svg（用户提供的原始 SVG）。构建脚本通过 macOS sips 渲染资源并生成 ICNS。

登录页与工作台使用同一套原色标志轮播，标志和模型名从右上滑入、向左下淡出，并由光环内的径向渐变遮罩裁切。厂商标志来自 [Lobe Icons](https://github.com/lobehub/lobe-icons)，随应用打包；模型名称按 [models.dev](https://models.dev/) 于 2026-12-17 核对，集中维护在 `FeaturedModel`，仅用于展示。启用系统「减少动态效果」时，轮播停留在当前模型。

## 兼容旧版

保留 `app.relaykit.mac` bundle / 钥匙串标识、`~/Library/Application Support/RelayKit/` 数据目录、`relaykit` Codex 提供方标识以及 RK 激活码格式，确保已有账号、额度和配置继续可用。界面、可执行文件、应用包、安装包、服务健康检查和后台统一使用 ChentoAI。

0.4.0 需重启源码服务；启动脚本会提示旧版本。旧版 DMG 保留用于归档，勿同时运行两个客户端。详细操作见「本机测试指南.md」。应用使用本机临时签名，未做 Apple 公证。
