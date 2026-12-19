# LlamaDeck

面向 Windows x64 `llama.cpp` 的 Electron 便携桌面工作站。无需安装、开箱即用，将模型管理、参数调优、服务运维、多模态对话测试与硬件温控整合在统一的桌面界面中；所有配置、预设与运行日志均保存在应用目录旁的 `LlamaDeck-data` 便携目录内。

## 核心功能

- **服务启动与智能调优**
  - 支持 **单模型**、**多模型路由（`--models-dir` / `--models-max`）** 以及 **多实例并行管理**。
  - 结合本机 GPU 显存与 GGUF 架构元数据提供实时显存预警，并提供一键 **「智能推荐」**，自动推荐合适的 `GPU 层数`、`上下文长度`、`Flash Attention` 与 KV 缓存量化。
  - 自动解析所选 `llama-server.exe --help` 参数定义，提供分类官方参数、场景模板与双向同步命令行编辑器；支持多 LoRA 缩放（`--lora-scaled`）、同目录 `mmproj` 自动提示、Draft/Speculative 加速与 `--device` 计算设备选择。
- **本地模型库与在线 GGUF 获取**
  - 后台多线程递归扫描 `.gguf` 文件，自动聚合多文件分片，提供结构完整性校验、收藏/自定义标签/备注、资源管理器定位与安全移入回收站。
  - 内置 GGUF 在线检索与下载器，支持 `HF-Mirror`、`魔搭 ModelScope` 与 `HuggingFace`，支持大模型分片队列下载、HTTP Range 断点续传与残留 `.part` 文件清理。
- **服务控制台与生态接入**
  - 实时展示系统内存/显存占用、`/slots` 并发槽位、推理速度（`tok/s`）与分级日志检索。
  - 提供一键复制接入片段：**API URL、cURL、Python SDK、Cherry Studio / Open WebUI、Continue.dev、Cline**。
  - 支持服务崩溃指数退避自动重启守护、系统托盘常驻、Windows 开机自启以及原生桌面通知。
- **内置多模态对话测试台**
  - 直连本机 OpenAI 兼容接口进行流式对话与图片粘贴/上传测试，支持 Markdown 代码渲染、本地多会话持久化、Markdown 导出、`TTFT` / `tok/s` 指标徽章与多轮测速基准对比。
- **硬件与温控监控**
  - 实时采集本机 CPU / GPU 温度、负载、显存、功耗、风扇、60 秒趋势曲线与模型磁盘空间，支持自定义 GPU 高温告警阈值。
- **桌面交互与外观**
  - 无边框标题栏、可折叠侧边栏、`Ctrl+K` 全局命令面板、5 套主题色 + 浅色/深色模式、中英文（`zh-CN` / `en`）界面切换。

## 快速上手

1. 在 **设置** 中添加已解压的 `llama.cpp`（CPU / CUDA / Vulkan 等）目录，或直接检查并下载官方 Windows 发布包。
2. 在 **模型** 页添加本地模型目录（源文件保持原位，不复制），或使用内置下载器获取 GGUF 模型。
3. 在 **启动** 页选择引擎与模型，按需调整参数（或点击「智能推荐」），点击右上角启动服务即可通过本机 OpenAI 兼容接口访问。

> 默认仅监听 `127.0.0.1`；切换为局域网监听（`0.0.0.0`）时需配置 API Key。

## 开发与验证

- 运行环境：Node.js 22.12+（已在 Node.js 24 验证）

```powershell
npm install
npm run dev
```

常用验证命令：

```powershell
npm test
npm run build
npm run smoke:dev
```

> 修改 `electron/` 主进程或 `preload.cjs` 后，需重启 `npm run dev` 以加载变更。

## 便携打包

```powershell
npm run package
```

默认输出 `release/LlamaDeck-*-win-x64-portable.zip`。解压后双击 `LlamaDeck.exe` 即可运行，无需安装或预装 Node.js；迁移电脑时连同同级 `LlamaDeck-data` 目录一并复制即可保留配置与预设。如需单文件便携 EXE，可运行 `npm run package:exe`。
