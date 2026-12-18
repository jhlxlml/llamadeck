const http = require('http');

function health(endpoint, timeout = 1000, options = {}) {
  return new Promise((resolve) => {
    let timer;
    const finish = value => { clearTimeout(timer); resolve(value); };
    const headers = options.apiKey ? { Authorization: `Bearer ${options.apiKey}` } : undefined;
    const request = http.get(`${endpoint.replace(/\/$/, '')}/health`, { timeout, headers }, (response) => {
      response.resume();
      finish(response.statusCode === 200);
    });
    request.on('error', () => finish(false));
    request.on('timeout', () => { request.destroy(); finish(false); });
    timer = setTimeout(() => { request.destroy(); finish(false); }, timeout);
  });
}

async function waitForHealth(endpoint, isAlive, options = {}) {
  const attempts = options.attempts ?? (options.deadlineMs ? Infinity : 30);
  const intervalMs = options.intervalMs ?? 500;
  const deadline = Date.now() + (options.deadlineMs ?? Infinity);
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    if (!isAlive() || Date.now() >= deadline) return false;
    if (await health(endpoint, Math.max(1, Math.min(options.timeoutMs ?? 1000, deadline - Date.now())), options)) return isAlive();
    if (attempt + 1 < attempts) await new Promise((resolve) => setTimeout(resolve, Math.max(0, Math.min(intervalMs, deadline - Date.now()))));
  }
  return false;
}

module.exports = { health, waitForHealth };
