function createWatchdog({
  maxRetries = 3,
  delaysMs = [2000, 5000, 10000],
  windowMs = 5 * 60 * 1000,
  now = () => Date.now(),
  schedule = (fn, ms) => setTimeout(fn, ms),
  cancel = (handle) => clearTimeout(handle),
  onRestart = () => {},
  onLog = () => {},
  onNotify = () => {},
} = {}) {
  let lastInput = null;
  let wasReady = false;
  let manualStop = false;
  let lastStatus = 'stopped';
  let retryTimes = [];
  let pendingTimer = null;

  function clearTimer() {
    if (pendingTimer !== null) {
      cancel(pendingTimer);
      pendingTimer = null;
    }
  }

  function recordStart(input) {
    clearTimer();
    lastInput = input;
    manualStop = false;
  }

  function recordManualStop() {
    manualStop = true;
    wasReady = false;
    clearTimer();
  }

  function handleState(state, { autoRestart = false, notifications = true } = {}) {
    const prev = lastStatus;
    lastStatus = state?.status || 'stopped';
    const presetName = state?.preset?.name || lastInput?.preset?.name || 'llama-server';

    if (lastStatus === 'ready' && prev !== 'ready') {
      wasReady = true;
      if (notifications) {
        onNotify({
          title: 'LlamaDeck 服务已就绪',
          body: `${presetName} 正在监听 ${state.endpoint || ''}`.trim(),
        });
      }
      return;
    }

    if (lastStatus === 'stopped') {
      wasReady = false;
      clearTimer();
      return;
    }

    if (lastStatus === 'failed' && prev !== 'failed') {
      const crashedAfterReady = wasReady && !manualStop;
      wasReady = false;
      if (notifications && !manualStop) {
        onNotify({
          title: 'LlamaDeck 服务异常退出',
          body: `${presetName}: ${(state?.message || '进程意外终止').slice(0, 140)}`,
        });
      }

      if (autoRestart && crashedAfterReady && lastInput) {
        const current = now();
        retryTimes = retryTimes.filter((t) => current - t < windowMs);
        if (retryTimes.length >= maxRetries) {
          onLog(`[watchdog] ${presetName} 在 5 分钟内已达到最大自动重启次数 (${maxRetries})，停止自动拉起。\n`);
          return;
        }
        const attempt = retryTimes.length + 1;
        const delay = delaysMs[Math.min(retryTimes.length, delaysMs.length - 1)] || 5000;
        retryTimes.push(current);
        onLog(`[watchdog] 检测到 ${presetName} 意外退出，将在 ${Math.round(delay / 1000)} 秒后进行第 ${attempt}/${maxRetries} 次自动重启…\n`);
        const captured = lastInput;
        clearTimer();
        pendingTimer = schedule(() => {
          pendingTimer = null;
          if (manualStop) return;
          if (notifications) {
            onNotify({
              title: 'LlamaDeck 自动重启守护',
              body: `正在第 ${attempt}/${maxRetries} 次自动拉起 ${presetName}`,
            });
          }
          onRestart(captured);
        }, delay);
      }
    }
  }

  function dispose() {
    clearTimer();
  }

  return { recordStart, recordManualStop, handleState, dispose };
}

module.exports = { createWatchdog };
