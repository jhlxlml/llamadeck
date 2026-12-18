const { execFile } = require('child_process');

async function terminateProcessTree(target) {
  if (!target?.pid || target.exitCode !== null || target.signalCode !== null) return;
  const exited = new Promise(resolve => target.once('exit', resolve));
  if (process.platform === 'win32') await new Promise(resolve => execFile('taskkill', ['/PID', String(target.pid), '/T', '/F'], { windowsHide: true, timeout: 3000 }, error => { if (error) { try { target.kill(); } catch {} } resolve(); }));
  else { try { target.kill('SIGTERM'); } catch {} }
  await Promise.race([exited, new Promise(resolve => setTimeout(resolve, 1500))]);
  if (target.exitCode === null && target.signalCode === null) { try { target.kill('SIGKILL'); } catch {} await Promise.race([exited, new Promise(resolve => setTimeout(resolve, 1500))]); }
  if (target.exitCode === null && target.signalCode === null) throw Error('无法确认 llama-server 已退出，请检查任务管理器。');
}

module.exports = { terminateProcessTree };
