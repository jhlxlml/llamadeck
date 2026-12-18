const fs = require('fs');
const path = require('path');

const serverNames = ['llama-server.exe', 'server.exe'];

function isFile(file) {
  try { return fs.statSync(file).isFile(); } catch { return false; }
}

function collectExecutables(directory, depth, found = []) {
  if (depth < 0) return found;
  let entries;
  try { entries = fs.readdirSync(directory, { withFileTypes: true }); } catch { return found; }
  entries.sort((left, right) => left.name.localeCompare(right.name));
  for (const name of serverNames) {
    const entry = entries.find((item) => item.isFile() && item.name.toLowerCase() === name);
    if (entry) found.push(path.join(directory, entry.name));
  }
  for (const entry of entries) {
    if (entry.isDirectory()) collectExecutables(path.join(directory, entry.name), depth - 1, found);
  }
  return found;
}

function backendFor(executablePath) {
  let names = [];
  try { names = fs.readdirSync(path.dirname(executablePath)); } catch {}
  for (const [module, kind] of [['cuda', 'cuda'], ['hip', 'rocm'], ['vulkan', 'vulkan'], ['sycl', 'sycl'], ['opencl', 'opencl'], ['cpu', 'cpu']]) {
    const found = names.find(name => new RegExp(`^ggml-${module}(?:[-_.].*)?\\.dll$`, 'i').test(name));
    if (found) return { kind, evidence: found };
  }
  return { kind: 'unknown', evidence: '' };
}

function inspectEngine(directory) {
  if (typeof directory !== 'string' || !directory.trim()) {
    return { executablePath: undefined, candidates: [], kind: 'unknown', valid: false, message: '引擎目录为空。' };
  }
  const direct = serverNames.map((name) => path.join(directory, name)).find(isFile);
  const candidates = direct ? [direct] : collectExecutables(directory, 4);
  if (!candidates.length) {
    return { executablePath: undefined, candidates: [], kind: 'unknown', valid: false, message: '未找到 llama-server.exe 或 server.exe。' };
  }
  if (!direct && candidates.length > 1) {
    return { executablePath: undefined, candidates, kind: 'unknown', valid: false, message: `目录中找到 ${candidates.length} 个服务程序，无法安全判断要使用哪一个；请直接选择包含目标 EXE 的目录。` };
  }

  const executablePath = candidates[0];
  const backend = backendFor(executablePath);
  const message = backend.kind === 'unknown'
    ? '找到唯一的服务程序，后端类型未知；启动前将执行 --help 自检。'
    : `找到 ${backend.evidence}（${backend.kind.toUpperCase()} 后端模块）；实际卸载情况以运行日志为准。`;
  return { executablePath, candidates, kind: backend.kind, valid: true, message };
}

module.exports = { inspectEngine };
