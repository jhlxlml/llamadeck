# Changelog

## v0.6.0 (2026-12-19)
- **GGUF 本地模型工具箱**：模型库新增可视化量化（`llama-quantize`）与分片合并（`llama-gguf-split --merge`）工具弹窗，支持实时日志输出、任务中止与完成后自动入库。
- **测试台开发者模式 & 双模型 A/B 对比**：支持 `response_format` JSON Schema 结构化输出与 OpenAI `tools`（Function Calling）流式调试；新增「并排 A/B」并行对比模式。
- **设置页 Studio 重构 & 应用内更新**：重构 5 分类侧栏设置页，新增「关于与更新」面板（GitHub Releases 检查更新、应用内下载便携 ZIP 更新包、运行时信息与快捷键总览 `Ctrl+/`）。
- **API 吞吐观测 & 自动化发版**：服务控制台新增 API 推理吞吐折线与累计请求统计；接入 GitHub Actions CI 与 Windows 便携版自动打包 Release 流水线，并修复开发模式退出残留问题。

## v0.5.0 (2026-12-19)
- **智能显存适配**：启动页接入真实 GPU 显存采集，新增四级显存预警徽章与「智能推荐」一键调优（自动计算 GPU 层数、上下文、Flash Attention 与 KV 量化）。
- **在线 GGUF 下载器**：模型库内置 `HF-Mirror / 魔搭 ModelScope / HuggingFace` 检索与断点续传下载器，支持大模型分片整组排队下载、`.part` 残留清理及模型安全移入回收站。
- **守护进程与系统通知**：新增服务崩溃指数退避自动重启守护、Windows 原生桌面通知（就绪 / 崩溃 / 下载完成 / GPU 高温预警）及自定义 GPU 高温阈值设置。
- **测试台与生态接入**：测试台新增本地多会话自动持久化、Markdown 导出、TTFT 语义徽章与历史测速柱状图对比；控制台新增 Cherry Studio / Open WebUI、Continue.dev、Cline 一键接入配置。
- **Studio UI/UX 重构**：重构启动页单行预设栏与左右两栏信息架构，全站高频按钮精简为纯图标，25 个封闭图标升级为实心风格，补齐前端核心视图单测。

## v0.4.0
- 新增多实例并行运行池（`InstancePool`）、硬件与温控监控页（CPU/GPU 温度、多卡显存、60 秒趋势图、磁盘空间）、GitHub Releases 一键下载解压引擎。
- 无边框自定义标题栏、可折叠侧边栏、`Ctrl+K` 全局命令面板与三级控件高度统一体系。

## v0.3.0
- 新增完整中英文双语（`zh-CN / en`）及键位一致性测试、测试台 Markdown 渲染与测速历史对比表、模型自定义标签与备注、路由模式模型切换。

## v0.2.0
- 新增内置流式对话测试台（支持多模态图片粘贴/上传、3 轮测速）、多模型路由模式（`--models-dir` / `--models-max`）、架构级 KV 缓存估算、多 LoRA 缩放权重与 `--list-devices` 设备选择。

## v0.1.0
- 初始 Windows x64 便携 Electron 启动器：引擎与模型扫描、官方 `--help` 参数解析、双向命令行汇总、启动前预检、运行日志与系统托盘。
