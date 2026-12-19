const { spawn } = require('child_process');
const path = require('path');
const { runtime } = require('./electron-runtime.cjs');
const devUrl = 'http://127.0.0.1:1420/';
function launchOptions(source = process.env) {
  const env = { ...source, VITE_DEV_SERVER_URL: devUrl };
  delete env.ELECTRON_RUN_AS_NODE;
  return { cwd: path.resolve(__dirname, '..'), env, stdio: 'inherit', windowsHide: false };
}
function startDevelopment() {
  try {
    const executable = runtime();
    console.log(`[dev] 正在打开 LlamaDeck：${executable}`);
    console.log(`[dev] 页面地址：${devUrl}`);
    const args = ['.', '--disable-gpu', '--in-process-gpu'];
    if (process.argv.includes('--verify')) args.push('--dev-smoke-test');
    const child = spawn(executable, args, launchOptions());
    child.once('error', error => { console.error(`[dev] 无法启动 Electron：${error.message}`); process.exit(1); });
    child.once('exit', (code, signal) => {
      if (code !== 0 && code !== null) console.error(`[dev] Electron 已退出，退出码：${code}，信号：${signal || '无'}。请保留上方完整报错。`);
      process.exit(code === 0 || code === null ? 0 : 1);
    });
    const shutdown = () => {
      try { child.kill(); } catch {}
      process.exit(0);
    };
    process.once('SIGINT', shutdown);
    process.once('SIGTERM', shutdown);
  } catch (error) {
    console.error(`[dev] Electron 运行时不可用：${error.message}\n请检查 vendor 中的本地运行时或 npm 安装的 Electron 是否完整。`);
    process.exitCode = 1;
  }
}
if (require.main === module) startDevelopment();
module.exports = { devUrl, launchOptions };
