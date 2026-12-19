const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const QUANT_TYPES = [
  'Q4_K_M',
  'Q4_K_S',
  'Q5_K_M',
  'Q5_K_S',
  'Q6_K',
  'Q8_0',
  'IQ4_XS',
  'IQ4_NL',
  'IQ3_M',
  'Q3_K_M',
];

function findToolExecutable(engineDir, names) {
  if (!engineDir || typeof engineDir !== 'string') return '';
  const dirs = [engineDir, path.join(engineDir, 'bin'), path.join(engineDir, 'build', 'bin'), path.join(engineDir, 'build', 'bin', 'Release')];
  for (const dir of dirs) {
    for (const name of names) {
      const full = path.join(dir, name);
      try {
        if (fs.existsSync(full) && fs.statSync(full).isFile()) return full;
      } catch {}
    }
  }
  return '';
}

function detectEngineTools(engineDir) {
  const quantizePath = findToolExecutable(engineDir, ['llama-quantize.exe', 'quantize.exe']);
  const splitPath = findToolExecutable(engineDir, ['llama-gguf-split.exe', 'gguf-split.exe']);
  return { quantizePath, splitPath };
}

function buildQuantizeOutputPath(sourceFile, quantType) {
  const safeType = String(quantType || 'Q4_K_M').toUpperCase().replace(/[^A-Z0-9_]/g, '');
  if (!QUANT_TYPES.includes(safeType)) throw Error(`不支持的量化格式：${quantType}`);
  const dir = path.dirname(sourceFile);
  const base = path.basename(sourceFile, path.extname(sourceFile));
  const cleaned = base.replace(/-(?:F32|F16|BF16|Q\d_[A-Z0-9_]+|IQ\d_[A-Z0-9_]+)$/i, '');
  return path.join(dir, `${cleaned}-${safeType}.gguf`);
}

function buildMergeOutputPath(sourceFile) {
  const dir = path.dirname(sourceFile);
  const base = path.basename(sourceFile, path.extname(sourceFile));
  const cleaned = base.replace(/-\d{5}-of-\d{5}$/i, '');
  return path.join(dir, `${cleaned}-merged.gguf`);
}

function createModelToolRunner() {
  let activeProc = null;

  function cancel() {
    if (!activeProc) return false;
    try { activeProc.kill(); } catch {}
    activeProc = null;
    return true;
  }

  function runProcess(executable, args, cwd, onLog) {
    if (activeProc) return Promise.reject(Error('已有正在执行的模型工具任务，请等待完成或先取消。'));
    return new Promise((resolve, reject) => {
      const proc = spawn(executable, args, { cwd, windowsHide: true });
      activeProc = proc;
      proc.stdout?.setEncoding('utf8');
      proc.stderr?.setEncoding('utf8');
      let tail = '';
      const push = (chunk) => {
        tail = (tail + chunk).slice(-4000);
        onLog(chunk);
      };
      proc.stdout?.on('data', push);
      proc.stderr?.on('data', push);
      proc.once('error', (err) => {
        activeProc = null;
        reject(err);
      });
      proc.once('exit', (code) => {
        activeProc = null;
        if (code === 0) resolve({ ok: true });
        else reject(Error(`工具执行失败（退出码 ${code}）：\n${tail.trim().slice(-500)}`));
      });
    });
  }

  async function quantize({ engineDir, sourceFile, quantType, onLog = () => {} }) {
    const { quantizePath } = detectEngineTools(engineDir);
    if (!quantizePath) throw Error('所选引擎目录中未找到 llama-quantize.exe。');
    const outputFile = buildQuantizeOutputPath(sourceFile, quantType);
    if (path.resolve(outputFile).toLowerCase() === path.resolve(sourceFile).toLowerCase()) {
      throw Error('输出文件不能与源文件相同。');
    }
    await runProcess(quantizePath, [sourceFile, outputFile, String(quantType).toUpperCase()], path.dirname(quantizePath), onLog);
    return { outputFile };
  }

  async function mergeShards({ engineDir, sourceFile, onLog = () => {} }) {
    const { splitPath } = detectEngineTools(engineDir);
    if (!splitPath) throw Error('所选引擎目录中未找到 llama-gguf-split.exe。');
    const outputFile = buildMergeOutputPath(sourceFile);
    await runProcess(splitPath, ['--merge', sourceFile, outputFile], path.dirname(splitPath), onLog);
    return { outputFile };
  }

  return { quantize, mergeShards, cancel };
}

module.exports = {
  QUANT_TYPES,
  detectEngineTools,
  buildQuantizeOutputPath,
  buildMergeOutputPath,
  createModelToolRunner,
};
