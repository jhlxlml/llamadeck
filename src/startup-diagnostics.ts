import type { StartupDiagnostic } from './types';

export function diagnoseFailure(message: string): StartupDiagnostic {
  const value = message.toLowerCase();
  if (/out of memory|outofmemory|显存|vram|failed to allocate|cannot allocate/.test(value)) return { code: 'memory', title: '显存或内存不足', detail: '模型、上下文或并发配置超过了可用资源。', action: '降低 GPU 层数、上下文长度、批大小或并发数；也可改用 CPU 引擎。' };
  if (/cudart|cublas|cudnn|dll|0xc0000135|module could not be found|cuda.*(?:not found|unavailable|driver|initializ)/.test(value)) return { code: 'cuda', title: 'CUDA 运行环境不可用', detail: '未找到 CUDA 运行库或引擎 DLL 无法加载。', action: '确认 llama.cpp CUDA 发布包完整，并安装或更新匹配的 NVIDIA 驱动。' };
  if (/unknown argument|unrecognized option|invalid option|raw parameter conflicts|参数/.test(value)) return { code: 'parameter', title: '启动参数不兼容', detail: '当前 llama.cpp 版本不支持某个已启用参数，或原始参数与表单参数冲突。', action: '关闭对应官方参数，或重新读取当前引擎的 --help 后再启动。' };
  if (/address already in use|port .*already in use|bind.*failed|listen.*failed/.test(value)) return { code: 'port', title: '端口已被占用', detail: '服务无法监听当前设置的端口。', action: '停止占用该端口的程序，或在启动配置中换一个端口。' };
  if (/model.*not found|failed to load model|cannot.*open.*model|no such file|gguf/.test(value)) return { code: 'model', title: '模型或资产无法加载', detail: '主模型、视觉投影或 LoRA 文件不存在、损坏或无法读取。', action: '确认对应文件路径、权限和 GGUF 文件完整性。' };
  return { code: 'generic', title: '服务未能启动', detail: message || '服务未能在规定时间内通过健康检查。', action: '查看下方原始日志以定位具体的 llama.cpp 输出。' };
}
