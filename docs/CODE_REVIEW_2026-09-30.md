# LlamaDeck 代码审查（2026-09-30）

本次审查覆盖 src、electron、electron/services、scripts、构建配置、现有测试和样式。只新增本报告，没有修改应用实现、用户配置、模型或引擎，没有打包。

## 验证与判断依据

- 现有测试：7 个文件、24 项测试通过。进程清理测试出现 taskkill 的拒绝访问输出，测试通过包含 kill 回退，不能视为进程树清理已全面验证。
- TypeScript 检查和 Electron CJS 文件语法检查通过。
- 用内存中转译的实际前端函数复现了参数残留、上下文覆盖、Draft 参数抛错、PowerShell 解析失败。
- 用替换系统调用的主进程模拟环境执行实际 IPC 处理函数，复现了两个并行启动请求产生两个受管理进程，以及停止时 failed → stopped 的错误状态序列。未启动真实模型服务。
- 读取本机 b10950 CPU 引擎的 --help，确认文本参数的错误控件类型和布尔开关的默认值问题。
- 只读取本机 Sanskrit GGUF 的元数据，确认 architecture=gemma3、quantization=Q4_K_M、contextLength=32768、sizeLabel=268M，但 parameterCount 未识别。
- 没有做图形界面实机回归、真实 CUDA 推理性能比较或打包启动检查。卡顿和布局风险依据执行路径判断，不能据此认定 CUDA 推理速度差异的原因。

P1：优先修复，影响稳定性、实际启动参数、数据保存。P2：随后修复，影响功能正确性与体验。P3：工程和交互收敛。

## P1：优先修复

### P1-01 参数汇总仍存在可触发黑屏的路径（已复现函数异常）

位置：src/command-model.ts:129、src/command-model.ts:154、src/CommandSummary.tsx:10、src/main.tsx:13。

粘贴带 --model-draft 和 --spec-type 的完整命令时，applyCommand 没有把它们写入 draftModelPath/speculativeType，而是放入 officialArgs。接着 commandFor 抛出“--model-draft 已由启动配置控制”。预览的初始化/effect 没有捕获这类异常，应用也没有 React 错误边界。应用命令时的 try/catch 不覆盖随后发生的 React 渲染/effect。

建议：完整映射结构化参数；把预览生成错误显示在汇总区域；为应用增加可恢复的错误边界。不能靠吞掉异常继续展示错误命令。

### P1-02 上下文表单值可能与实际启动值不一致（已复现）

位置：src/LaunchView.tsx:21、src/command-model.ts:81、electron/command-core.cjs:82。

粘贴 -c 8192 后，contextSize 与 officialArgs['--ctx-size'].value 都为 8192。再在上下文表单改为 2048，只更新 contextSize；生成器仍优先使用官方参数中的 8192。实际启动、汇总和内存检查因此可能使用不同值。GPU 层数输入目前有专门同步逻辑，上下文没有。

建议：每个参数只保留一个实际值来源，开关状态与参数值分开管理；所有输入入口统一更新同一状态。

### P1-03 粘贴完整命令不会完整替换原配置（已复现）

位置：src/command-model.ts:131。

applyCommand 从旧 officialArgs 开始，仅关闭上下文、GPU、并发、温度四项。旧的 top-p、Flash Attention、reasoning 等，即使不在新命令里也仍启用。旧 draftModelPath/speculativeType 同样被保留。复现：旧 top-p=0.2，粘贴只有模型和温度的完整命令，top-p=0.2 仍存在。

建议：明确“完整命令替换”的语义，从空的参数集合重建；未出现的可选参数关闭。重复旗标也要按对应参数支持的语义保留，不能全部压缩为单个字典值。

### P1-04 服务启动缺少并发锁，进程事件使用全局状态（模拟实际处理函数已复现）

位置：electron/main.cjs:80、electron/main.cjs:81。

child 的检查在 await isPortFree 之前，赋值在之后；并行请求都可能通过检查。模拟两个不同端口的启动请求确实产生两个进程，而全局 child 只保留最后一个。旧进程的 exit/error 回调没有会话身份检查，可能清空新进程引用或覆盖新服务状态。停止时先杀进程、后设置 stopped，exit 回调会先发出 failed；模拟得到 failed → stopped。

建议：端口检查前获取启动锁；为每次启动分配会话 ID；事件回调只操作对应会话。停止应先进入 stopping，再等待对应进程退出。超时清理应统一使用进程树终止并确认退出。

### P1-05 主进程同步诊断仍会卡住交互（代码路径确认）

位置：electron/main.cjs:27、electron/main.cjs:49、electron/main.cjs:76、electron/services/engine-resolver.cjs:10。

启动前检查调用 systemStats，内部同步执行 PowerShell/CIM 和 nvidia-smi，且没有超时。上下文、监听地址、端口、引擎选择等变化都会触发检查；即使取消引擎选择，只要模型仍存在也会执行资源检查。添加引擎又同步执行最长 8 秒的 --version，目录搜索也在主进程递归执行。

这可以解释选择控件和监听地址一起等待的现象，具体耗时仍需实机测量。

建议：外部诊断改为异步并设置超时；资源信息缓存、低频刷新；引擎目录扫描移至工作线程。轻量参数校验不要依赖每次启动 PowerShell。

### P1-06 配置输入未做完整类型校验，异常没有统一承接（已确认）

位置：electron/main.cjs:28、electron/main.cjs:61、src/SimpleApp.tsx:24、src/SimpleApp.tsx:91。

normaliseSettings 先修正 favorites/language，随后 ...settings 又覆盖修正结果；传入 favorites:null 后返回的仍是 null，已复现。目录数组元素、preset 字段、loraPaths、官方参数值也缺少完整结构验证。配置加载与多数异步按钮没有 catch；坏数据可进入组件并导致 .map/.filter/.trim 等调用失败。错误边界缺失会扩大影响。

建议：主进程对读盘和所有导入的数据做统一 schema 校验与迁移，验证通过后再保存；前端加载失败应显示恢复入口和可读错误。

### P1-07 损坏配置的自动加载会覆盖可用备份（代码可确认）

位置：electron/main.cjs:19、electron/main.cjs:20、electron/main.cjs:54。

settings.json 读取/解析失败时 json 返回默认值，settings:load 随即保存默认值；write 又先把损坏的 settings.json 复制到 settings.json.backup，覆盖原来的可用备份。一次启动可能同时失去当前配置和可恢复备份。

建议：加载失败时优先校验备份，保留损坏文件供恢复；未经成功读取和迁移，不自动写回默认值。

### P1-08 单文件 EXE 的便携数据根目录错误（代码及本机打包模板确认）

位置：electron/main.cjs:14、package.json:16。

package:exe 使用 electron-builder portable。其模板在临时目录解包，再设置 PORTABLE_EXECUTABLE_DIR 为用户启动的外层 EXE 目录。应用却使用 path.dirname(process.execPath)，它在此模式下是临时解包目录。配置/日志可能无法留在外层 EXE 旁，重启后可能丢失。默认 ZIP 解压方式不受这条路径影响。

另有问题：启动顶层直接 mkdirSync 创建 profile，所在目录不可写时没有明确恢复提示。

建议：单文件模式优先使用 PORTABLE_EXECUTABLE_DIR；普通解压模式使用 EXE 目录。先检查可写性并显示清晰错误。

## P2：功能正确性与使用体验

### P2-01 启动检查不控制实际启动，参数错误可绕过检查

位置：src/SimpleApp.tsx:65、src/SimpleApp.tsx:107、electron/services/argument-builder.cjs:3。

start 没有使用 preflight 的阻断结果；后端只检查路径、端口、LAN Key 和部分冲突，未校验未知旗标、值类型或必需值。直接构建时 extraArgs='nonsense' 仍被接受。官方参数的 valueErrors 只在组件中显示，也不传给后端校验。无引擎且空 checks 时界面还可能短暂显示检查通过。

建议：后端使用同一校验器控制启动；检查结果区分阻断错误、资源警告和未完成状态。

### P2-02 --help 的类型推断把文本参数做成数字框（真实 b10950 确认）

位置：electron/help-parser.cjs:18、src/OfficialParameters.tsx:129。

推断使用 /temp|int|size|.../ 在整行里匹配，template 命中 temp、print 命中 int。真实引擎的 --chat-template、--chat-template-file、--chat-template-kwargs、--reasoning-effort 被标记为 number，无法正确输入字符串或 JSON。多行说明也没有合并，范围与默认值常不完整。

建议：优先从占位符和参数定义识别类型，避免描述中的子串决定类型；保留无法可靠判断的参数为文本框。

### P2-03 无值开关会被附带错误值（真实 help 与生成器确认）

位置：src/OfficialParameters.tsx:86、src/OfficialParameters.tsx:98、electron/command-core.cjs:94。

--metrics 和 --jinja 的 help 分别给出 disabled/enabled 默认描述；UI 把它当作默认参数值，启用后生成 --metrics disabled / --jinja enabled，但这些开关 takesValue=false。没有默认值的开关又会被 validateValue 标成“请输入参数值”，却没有输入控件。

建议：布尔旗标不传值、不执行必填值校验；正反旗标需明确建模。

### P2-04 别名处理不完整，显示全部参数存在重复入口

位置：src/command-model.ts:3、electron/command-core.cjs:1、src/OfficialParameters.tsx:80。

真实引擎支持 -np 和 --temperature 等别名，静态别名表不完整；短旗标 -np 在汇总解析后进入 officialArgs 又被规范化丢弃。真实 help 的 --predict 主旗标、--n-predict 别名会同时生成常用项和全部参数项，可能重复发送。冲突检测也没有覆盖全部等价旗标。

建议：依据已读取的引擎定义建立完整的 canonical flag 映射，参数展示、解析、冲突检测共用。

### P2-05 参数分词与 Shell 往返不可靠（部分已复现）

位置：src/command-model.ts:97、electron/command-core.cjs:44、src/SimpleApp.tsx:67。

汇总分词支持单引号，后端附加参数分词只处理双引号并删除全部双引号；含空格的单引号值已复现被拆成多个实参。JSON/grammar 中的引号和转义不能可靠保留。PowerShell 带 & 的命令无法识别，已复现。前端把所有 '-' 开头 token 当作旗标检查，--reasoning-budget -1 中合法负数会被认为未知参数；也没有按 takesValue 检查 --jinja 后的任意裸文本。

建议：参数解析保留 argv 的真实边界，按所选 Shell 处理续行/引号；校验根据参数的值数量解析，不能只找 '-'。

### P2-06 参数能力读取会出现旧结果覆盖与失败被当作成功

位置：src/OfficialParameters.tsx:46、electron/main.cjs:39。

异步 load 没有请求身份或取消检查，快速切换引擎时旧引擎结果可能覆盖新引擎。helpOptions 忽略 execFile 的 _error，失败返回空列表；空列表又让所有常用参数都显示。切换引擎只过滤控件，不移除/告知仍启用但不支持的旧参数。

建议：以当前引擎文件身份缓存并拒绝过期结果；将读取失败与零参数区分；启动前检查当前版本能力。

### P2-07 引擎类型和 DLL 验证不足

位置：electron/services/engine-resolver.cjs:29、electron/main.cjs:76。

分类仅考虑 CUDA、CPU。含 ggml-vulkan.dll 及 ggml-cpu.dll 的目录可能显示 CPU，其他后端也未正确区分。valid 主要等于找到 EXE；CUDA 检查只需任意一个名称含 cuda/cublas 的 DLL 即通过，ggml-cuda.dll 本身便满足条件，不能证明依赖齐全。

建议：识别实际后端模块并允许多后端记录；运行轻量自检获取加载失败信息，不把“存在一个 DLL”显示为运行库完整。

### P2-08 控制台部分信息来自正在编辑的预设

位置：src/ServerView.tsx:6、src/SimpleApp.tsx:139。

服务 A 运行时切换到预设 B，地址仍来自 A，但 cURL 的 model 与是否需要 API Key 来自 B；示例可能不匹配正在运行的服务。ready 后也没有持续健康状态更新，进程仍在但 HTTP 不可用时仍显示运行中。

建议：服务状态保留脱敏的启动配置快照，控制台基于该快照展示；健康更新低频执行，并与进程状态分开。

### P2-09 启动失败的原始原因丢失，诊断分类和超时文案错误

位置：electron/main.cjs:35、electron/main.cjs:80、src/startup-diagnostics.ts:5。

正常非零退出只保存 exited(code)，丢失已收集 stderr；多数参数/模型错误只能得到泛化诊断。CUDA 匹配在内存不足之前，CUDA error: out of memory 被分类为运行库缺失，已复现。实际超时配置为 60/90/120 秒，错误文案却固定 15 秒；健康尝试数也不是严格时间截止。

建议：结合退出码与近期原始错误诊断；优先匹配具体错误；超时使用截止时间和实际配置文案。

### P2-10 扫描可能遗漏文件，并产生重复模型

位置：electron/model-scan-worker.cjs:75。

目录中有 models 子目录时只扫描这个子目录，根目录和其他子目录中的模型/mmproj/LoRA 被跳过。添加父目录及其子目录会重复扫描，没有按真实路径去重，产生重复选项和 React key。扫描失败被 catch 静默吞掉，看起来像空库或部分成功。

建议：始终按用户所选根目录扫描，按路径去重，并返回目录级失败信息。

### P2-11 GGUF 元数据解析仍会丢信息（本机模型与边界复现确认）

位置：electron/model-scan-worker.cjs:30、electron/model-scan-worker.cjs:43、electron/model-scan-worker.cjs:64。

固定只读 8 MB；遇到更大的元数据字段会整体失败，丢弃前面已经读到的架构/上下文等信息。未解析 tensor 信息；parameter_count 缺失时仅识别 B 后缀，不支持 M。因此本机 Sanskrit 的 268M 标签存在，但参数量仍为空。量化 file_type 映射也只覆盖部分类型。

建议：使用有界的按需读取/跳过，保存已解析信息；补齐 M/B/K 标签和必要的 tensor 统计及 file_type 映射。

### P2-12 “完整性”检查实际上只有四字节文件头检查

位置：electron/main.cjs:72、src/ModelsView.tsx:25。

只有 GGUF 四个字节的文件也会通过。没有核对版本、元数据边界、tensor 偏移/大小与文件长度，截断下载仍可能显示通过。

建议：界面先准确标注为文件头检查；进一步检查文件结构和数据范围。没有可信校验值时不要声称验证了内容完整性。

### P2-13 模型资产类型及 GPU/内存建议依据不足

位置：electron/model-scan-worker.cjs:8、electron/model-scan-worker.cjs:66。

任意 .bin/.safetensors 都被视为 LoRA，没有检查文件内容或当前引擎支持格式。GPU 层数仅根据参数量给出 999/40/32，没有模型实际层数、显存、KV 缓存等依据；内存估算又使用模型原生上下文而非当前运行配置。

建议：资产类型使用元数据加命名规则，并明确待确认类型；推荐卸载与资源估算需要实际结构及硬件数据，否则只展示带边界的粗略估计。

### P2-14 恢复/导入/重置配置的界面与磁盘状态可能不同步

位置：electron/main.cjs:61、src/SimpleApp.tsx:127、src/SimpleApp.tsx:140。

导入 presets=[] 的工作区，前端显示零预设，但后端因 if(presets.length) 不清空原 presets.json，下次启动旧预设回来。恢复备份只更新 settings，没有重新扫描模型/附件。重置或导入空目录没有使正在进行的旧扫描失效，旧结果返回后可能再次填充模型列表。

建议：工作区导入明确替换空集合；所有设置替换共用一条同步流程，并使旧扫描失效。

### P2-15 日志处理会放大卡顿，并不完全保留原始输出

位置：electron/main.cjs:37、electron/main.cjs:80、src/SimpleApp.tsx:96、src/ServerView.tsx:13。

每个 stdout/stderr 数据块都同步写盘并立即 IPC，前端随后更新顶层 state，其他页面和官方参数也会重新渲染。按数据块 trimEnd 并补换行，没有缓冲未完成的日志行，也没有增量 UTF-8 解码；跨数据块的文本可被切断。日志颜色只识别 warning/error 等文字，llama.cpp 常见的 W/E/I 等级缩写没有处理。

建议：有界队列、批量写入及批量发送；日志组件单独订阅并限频；保留原始字节/完整行，补齐等级格式识别。

### P2-16 IPC 订阅不支持清理，开发热更新可累积监听器

位置：electron/preload.cjs:7、src/SimpleApp.tsx:91。

onLog/onState 只添加监听，既不返回取消函数，effect 也不清理。开发热更新或重新挂载后可能重复接收状态与日志，增加渲染工作。关闭 StrictMode 没有解决监听生命周期问题。

建议：暴露 unsubscribe，并在 effect 清理时调用。

### P2-17 打包冒烟检查没有检查界面能否打开

位置：scripts/smoke-packaged.cjs:36、electron/main.cjs:86、package.json:27、package.json:44。

--smoke-test 在 registerIpc/createWindow 前退出，退出码 0 只能证明 Electron 主进程到达 ready，不能检测白屏、preload 缺失或 React 抛错。开发依赖使用 Electron 44.3.0，发布配置却使用本地 37.10.3，开发验证不能完整代表发布行为。

建议：以实际生产页面加载完成、preload 能力存在和根组件挂载作为通过条件；统一并锁定开发/发布运行时。现有模拟服务测试也没有执行完整 server:start 处理路径，缺少竞态和状态转移覆盖。

## P3：工程与交互收敛

### P3-01 页面异步交互和未应用命令草稿容易丢失

位置：src/ModelsView.tsx:18、src/CommandSummary.tsx:7、src/SimpleApp.tsx:137。

模型详情校验返回后无条件 setDetail，关闭弹窗后可被旧结果重新打开，连续选择不同模型也可能回到旧详情。页面采用条件挂载，切页会丢失未应用的汇总文本、官方参数展开与筛选状态。汇总草稿也不参与未保存提醒。

建议：详情请求带身份和取消检查；将需要保留的草稿放到稳定状态中，离开时使用已有未保存提示机制。

### P3-02 存在重复和失效实现，增加修复回归风险

位置：src/command-model.ts、electron/command-core.cjs、electron/command-utils.cjs、electron/main.cjs、src/simple-enhancements.css、src/theme-system.css。

前后端分别维护参数构建和格式化逻辑；command-utils 的测试覆盖部分已不在实际启动中使用的实现。main.cjs 留有旧扫描函数、重复 readMetrics 定义、重写 argsFor、未使用的诊断分类函数及已移除统计功能的实现。CSS 多轮覆盖与全局 !important 共存，同一组件规则分散在多个文件。

建议：使用兼容两种运行时的构建流程或主进程预览接口统一参数逻辑，不能再次把 CJS 直接导入开发前端。删去确认无调用的旧实现，按组件收敛样式。

### P3-03 配置与文档表达的能力存在偏差

位置：src/types.ts:1、src/SettingsView.tsx、README.md、scripts/package-portable.ps1:6。

language 字段保留中英枚举，但当前界面文案固定中文，没有语言切换能力。单预设导入导出 IPC 保留但新 UI 无入口。版本仍为 0.1.0，ZIP 脚本硬编码版本，不能对应迭代记录。README 的“只复制 portable EXE”与默认 ZIP 解压包需携带资源文件的方式混淆。模型详情弹窗缺少焦点捕获/恢复，部分参数控件缺少独立可访问名称。

建议：按当前实际产品能力修正文档和类型；统一版本源；决定隐藏能力的保留方式，再补齐必要入口与无障碍语义。

## 建议修复顺序

1. 参数状态与完整命令解析统一，修复预览抛错、上下文覆盖、参数残留；加入恢复性错误展示。
2. 后端统一参数校验，补齐官方文本参数、布尔开关及别名，真正阻断错误启动。
3. 服务会话和并发锁，修正停止/重启/超时状态，保留启动失败的有效日志。
4. 异步诊断与日志批处理，处理监听清理和模型扫描过期结果。
5. 配置校验、备份恢复及便携数据路径。
6. 模型元数据/结构校验、工作区同步、界面交互与生产页面冒烟检查。

建议先完成前五项稳定性工作，再评估 Web UI 集成。此前暂缓的 CUDA 推理速度差异继续保持独立待查，当前审查没有给出其根因结论。
