function diagnose(message) {
  const value = String(message || '').toLowerCase();
  if (/out of memory|outofmemory|显存|vram|failed to allocate|cannot allocate/.test(value)) return { code: 'memory', title: '显存或内存不足', detail: '模型、上下文或并发超过可用资源。', action: '降低 GPU 层数、上下文长度、批大小或并发。' };
  if (/cudart|cublas|cudnn|dll|0xc0000135|module could not be found|cuda.*(?:not found|unavailable|driver|initializ)/.test(value)) return { code: 'cuda', title: 'CUDA 运行环境不可用', detail: 'CUDA 运行库、驱动或引擎 DLL 无法加载。', action: '确认发布包完整，并安装匹配的 NVIDIA 驱动。' };
  if (/unknown argument|unrecognized option|invalid option|raw parameter conflicts|参数|旗标/.test(value)) return { code: 'parameter', title: '启动参数错误', detail: String(message), action: '修正对应参数，或重新读取当前引擎的 --help。' };
  if (/address already in use|port .*already in use|端口|bind.*failed|listen.*failed/.test(value)) return { code: 'port', title: '端口不可用', detail: String(message), action: '更换端口或停止占用端口的程序。' };
  if (/model.*not found|failed to load model|cannot.*open.*model|no such file|gguf|模型目录/.test(value)) return { code: 'model', title: '模型或资产无法加载', detail: String(message), action: '检查模型目录、文件路径、权限和完整性。' };
  return { code: 'generic', title: '服务未能启动', detail: String(message || '健康检查失败'), action: '查看原始日志了解具体原因。' };
}
module.exports = { diagnose };
