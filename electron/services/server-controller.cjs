const { EventEmitter } = require('events');

function redactSensitiveArgs(args) {
  const result = [];
  for (let index = 0; index < (args || []).length; index += 1) {
    const token = String(args[index]);
    if (token === '--api-key') {
      result.push(token);
      if (index + 1 < args.length) {
        result.push('<API_KEY>');
        index += 1;
      }
      continue;
    }
    if (/^--api-key=/i.test(token)) {
      result.push('--api-key=<API_KEY>');
      continue;
    }
    result.push(token);
  }
  return result;
}

class ServerController extends EventEmitter {
  constructor({ spawn, prepare, waitForHealth, terminate, formatCommand, diagnose, timeoutMs = 60000, healthCheck, healthIntervalMs = 5000, healthFailureThreshold = 3 }) {
    super(); Object.assign(this, { spawn, prepare, waitForHealth, terminate, formatCommand, diagnose, timeoutMs, healthCheck, healthIntervalMs, healthFailureThreshold });
    this.state = { status: 'stopped' }; this.session = null; this.sequence = 0;
  }
  publish(state) { this.state = state; this.emit('state', state); return state; }
  async start(input) {
    if (this.session) throw Error('已有服务正在启动、运行或停止。');
    const session = { id: ++this.sequence, process: null, stopping: false, stderr: '' };
    this.session = session; this.publish({ status: 'starting', phase: 'starting' });
    try {
      const launch = await this.prepare(input);
      if (this.session !== session || session.stopping) return this.state;
      const process = this.spawn(launch.executable, launch.args, { cwd: launch.cwd, windowsHide: true }); session.process = process;
      const snapshot = {
        status: 'starting',
        phase: 'loading-model',
        pid: process.pid,
        endpoint: launch.endpoint,
        startedAt: Date.now(),
        command: this.formatCommand(launch.executable, redactSensitiveArgs(launch.args)),
        preset: launch.preset ? { ...launch.preset, apiKey: launch.preset.apiKey ? '<configured>' : '' } : undefined,
      };
      this.publish(snapshot);
      const active = () => this.session === session && !session.stopping && process.exitCode === null && process.signalCode === null;
      process.stdout?.on('data', data => { if (this.session === session) this.emit('log', data.toString()); });
      process.stderr?.on('data', data => { if (this.session !== session) return; const text = data.toString(); session.stderr = (session.stderr + text).slice(-8000); this.emit('log', text); });
      process.once('error', error => { if (this.session === session && !session.stopping) this.fail(session, error.message, snapshot); });
      process.once('exit', (code, signal) => { if (this.session !== session || session.stopping) return; this.fail(session, `llama-server exited (${code ?? signal})\n${session.stderr}`, snapshot); });
      const timeoutMs = launch.timeoutMs || this.timeoutMs;
      const healthy = await this.waitForHealth(launch.probeEndpoint, active, { deadlineMs: timeoutMs, timeoutMs: 1000, intervalMs: 500, apiKey: launch.preset?.apiKey });
      if (this.session !== session || session.stopping) return this.state;
      if (healthy && active()) {
        this.publish({ ...snapshot, status: 'ready', phase: 'ready', health: { status: 'healthy' } });
        this.monitorHealth(session, launch, active);
        return this.state;
      }
      session.stopping = true;
      try { await this.terminate(process); }
      catch (error) { session.stopping = false; return this.publish({ ...snapshot, status: 'failed', phase: 'failed', message: error.message, diagnostic: this.diagnose(error.message) }); }
      return this.fail(session, `llama-server 未能在 ${Math.round(timeoutMs / 1000)} 秒内通过健康检查。\n${session.stderr}`, snapshot);
    } catch (error) {
      if (this.session !== session || session.stopping) return this.state;
      if (session.process) {
        session.stopping = true;
        try { await this.terminate(session.process); }
        catch (terminationError) { session.stopping = false; return this.publish({ ...this.state, status: 'failed', phase: 'failed', message: terminationError.message, diagnostic: this.diagnose(terminationError.message) }); }
      }
      return this.fail(session, error.message, this.state);
    }
  }
  monitorHealth(session, launch, active) {
    if (!this.healthCheck) return;
    let failures = 0;
    const schedule = () => {
      if (!active()) return;
      session.healthTimer = setTimeout(async () => {
        session.healthTimer = null;
        let ok = false;
        try { ok = await this.healthCheck(launch.probeEndpoint, 1500, { apiKey: launch.preset?.apiKey }); } catch {}
        if (!active()) return;
        failures = ok ? 0 : failures + 1;
        const status = failures >= this.healthFailureThreshold ? 'degraded' : ok ? 'healthy' : this.state.health?.status || 'healthy';
        // Only transitions notify the renderer; successful polling does not
        // trigger root rendering or terminate a potentially busy server.
        if (this.state.health?.status !== status) this.publish({ ...this.state, health: { status, message: status === 'degraded' ? '连续健康检查失败，进程仍在运行；请检查日志或重启服务。' : undefined } });
        schedule();
      }, this.healthIntervalMs);
      session.healthTimer.unref?.();
    };
    schedule();
  }
  clearHealth(session) { if (session.healthTimer) clearTimeout(session.healthTimer); session.healthTimer = null; }
  fail(session, message, snapshot) { if (this.session !== session) return this.state; this.clearHealth(session); this.session = null; return this.publish({ ...snapshot, status: 'failed', phase: 'failed', health: undefined, pid: undefined, message, diagnostic: this.diagnose(message) }); }
  async stop() {
    const session = this.session;
    if (!session) return this.publish({ status: 'stopped' });
    if (session.stopPromise) return session.stopPromise;
    this.clearHealth(session);
    session.stopping = true; this.publish({ ...this.state, phase: 'stopping' });
    session.stopPromise = (async () => {
      try {
        if (session.process) await this.terminate(session.process);
        if (this.session === session) { this.session = null; return this.publish({ status: 'stopped' }); }
        return this.state;
      } catch (error) {
        session.stopping = false;
        this.publish({ ...this.state, status: 'failed', phase: 'failed', message: error.message, diagnostic: this.diagnose(error.message) });
        throw error;
      } finally { session.stopPromise = null; }
    })();
    return session.stopPromise;
  }
}
module.exports = { ServerController };
