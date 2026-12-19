# LlamaDeck `v0.5.0`

面向 Windows x64 `llama.cpp` 的 Electron 便携桌面工作站。支持单模型与多模型路由、多实例并行运行、智能显存调优、内置多模态对话测试台、硬件温控监控与在线 GGUF 断点续传下载；所有配置与日志保存在应用目录旁的 `LlamaDeck-data` 便携目录中。

## 核心特性

- **启动与智能调优**
  - 支持 **单模型模式** 与 **多模型路由模式（`--models-dir` / `--models-max`）**，以及多实例并行管理。
  - 实时结合本机 GPU 显存与 GGUF 架构元数据提供 **显存预警（充裕 / 偏紧 / 回退内存 / 不足）** 与 **一键「智能推荐」**（自动推荐 GPU 层数、上下文、Flash Attention 与 KV 量化）。
  - 自动解析所选 `llama-server.exe --help` 能力，提供分组官方参数、场景模板与双向同步命令行编辑器；支持多 LoRA 缩放（`--lora-scaled`）、同目录 mmproj 自动提示、Draft/Speculative 与 `--device` GPU 选择。
- **模型库与在线下载器**
  - 后台多线程递归扫描 GGUF、自动聚合分片模型、结构完整性检查、收藏/标签/备注、资源管理器定位与**安全移入回收站**。
  - 内置 **GGUF 在线下载器**：支持 `HF-Mirror`、`魔搭 ModelScope` 与 `HuggingFace` 检索，自动聚合大模型分片一键队列下载，支持 `.part` HTTP Range 断点续传与残留文件清理。
- **服务控制台与生态接入**
  - 实时展示内存/显存占用、`/slots` 并发槽位、推理速度（`tok/s`）与分级日志过滤。
  - 内置一键复制接入模板：**API URL / cURL / Python SDK / Cherry Studio & Open WebUI / Continue.dev / Cline**。
  - 支持 **异常崩溃自动重启守护**（指数退避，5 分钟最多 3 次）与 **Windows 原生桌面通知**（就绪、崩溃、下载完成、GPU 高温告警）。
- **内置多模态对话测试台**
  - 直连本机 OpenAI 兼容接口进行流式对话与图片粘贴/上传测试，支持 Markdown 代码高亮渲染、**本地多会话持久化**、Markdown 导出、**TTFT / tok/s** 指标徽章与 **3 轮测速基准 + 柱状图对比**。
- **硬件与温控监控**
  - 实时采集本机 CPU / GPU 温度、负载、显存、功耗、风扇、60 秒 SVG 曲线与模型磁盘空间，支持自定义 GPU 高温桌面告警阈值。
- **Studio UI/UX**
  - 无边框自定义标题栏、可折叠侧边栏、`Ctrl+K` 全局命令面板、5 套主题色 + 浅色/深色模式、完整中英文（`zh-CN / en`）切换、系统托盘常驻与开机自启。

## 开发与验证

- 环境要求：Node.js 22.12+（当前验证环境为 Node.js 24）

```powershell
npm install
npm run dev
```

测试与构建：

```powershell
npm test
npm run build
npm run smoke:dev
```

> 更新 Electron 主进程（`electron/`）或 `preload.cjs` 后，请重启 `npm run dev`。

## 便携版打包发布

```powershell
npm run package
```

默认生成 `release/LlamaDeck-0.5.0-win-x64-portable.zip`（解压后运行 `LlamaDeck.exe`，无需安装、无需 Node.js，数据保存在同级 `LlamaDeck-data` 目录）。如需单文件 EXE 可运行 `npm run package:exe`。
