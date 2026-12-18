import { EventEmitter } from 'node:events';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ServerController } from './server-controller.cjs';
import { diagnose } from './startup-diagnostics.cjs';
function fakeProcess(pid = 1) { const child = new EventEmitter(); Object.assign(child, { pid, stdout: new EventEmitter(), stderr: new EventEmitter(), exitCode: null, signalCode: null }); return child; }
function fixture(overrides = {}) {
  const children = [];
  const controller = new ServerController({ prepare: async () => ({ executable: 'mock', args: [], endpoint: 'local', probeEndpoint: 'local', preset: { modelPath: 'a.gguf' } }), spawn: () => { const child = fakeProcess(children.length + 1); children.push(child); return child; }, waitForHealth: async () => true, terminate: async child => { child.exitCode = 0; child.emit('exit', 0); }, formatCommand: () => 'mock', diagnose, ...overrides });
  return { controller, children };
}
afterEach(() => vi.useRealTimers());
describe('managed session lifecycle', () => {
  it('checks HTTP health without emitting updates for every successful poll and recovers without killing the process', async () => {
    vi.useFakeTimers(); let healthy = true; const terminate = vi.fn(async child => { child.exitCode = 0; child.emit('exit', 0); });
    const healthCheck = vi.fn(async () => healthy), { controller } = fixture({ healthCheck, terminate });
    const states = []; controller.on('state', state => states.push(state));
    await controller.start({}); const count = states.length;
    await vi.advanceTimersByTimeAsync(10000); expect(states).toHaveLength(count);
    healthy = false; await vi.advanceTimersByTimeAsync(15000);
    expect(controller.state.status).toBe('ready'); expect(controller.state.pid).toBe(1); expect(controller.state.health.status).toBe('degraded'); expect(terminate).not.toHaveBeenCalled();
    healthy = true; await vi.advanceTimersByTimeAsync(5000); expect(controller.state.health.status).toBe('healthy');
    await controller.stop(); const calls = healthCheck.mock.calls.length; await vi.advanceTimersByTimeAsync(20000); expect(healthCheck).toHaveBeenCalledTimes(calls);
  });
  it('ignores a late health response from a stopped session', async () => {
    vi.useFakeTimers(); let release; const pending = new Promise(resolve => { release = resolve; });
    const { controller } = fixture({ healthCheck: () => pending, healthFailureThreshold: 1 });
    await controller.start({}); await vi.advanceTimersByTimeAsync(5000); await controller.stop(); await controller.start({}); release(false); await Promise.resolve(); await Promise.resolve();
    expect(controller.state.pid).toBe(2); expect(controller.state.health.status).toBe('healthy'); await controller.stop();
  });
  it('locks before preparation awaits and permits only one managed child', async () => {
    let release; const prepared = new Promise(resolve => { release = resolve; });
    const { controller, children } = fixture({ prepare: () => prepared });
    const first = controller.start({});
    await expect(controller.start({})).rejects.toThrow(/已有服务/);
    release({ executable: 'mock', args: [], endpoint: 'local', probeEndpoint: 'local' });
    expect((await first).status).toBe('ready'); expect(children).toHaveLength(1); await controller.stop();
  });
  it('does not emit failed when stopping and ignores an old exit after restart', async () => {
    const { controller, children } = fixture(), states = []; controller.on('state', state => states.push(state.status));
    await controller.start({}); const previous = children[0]; await controller.stop();
    expect(states).not.toContain('failed'); await controller.start({}); previous.emit('exit', 1); expect(controller.state.status).toBe('ready'); expect(controller.state.pid).toBe(2); await controller.stop();
  });
  it('cancels a pending startup without allowing it to spawn later', async () => {
    let release; const pending = new Promise(resolve => { release = resolve; });
    const { controller, children } = fixture({ prepare: () => pending }); const started = controller.start({}); await controller.stop(); release({}); await started; expect(children).toHaveLength(0); expect(controller.state.status).toBe('stopped');
  });
  it('preserves stderr and classifies CUDA OOM as memory', async () => {
    const { controller, children } = fixture(); await controller.start({}); children[0].stderr.emit('data', 'CUDA error: out of memory'); children[0].exitCode = 1; children[0].emit('exit', 1);
    expect(controller.state.diagnostic.code).toBe('memory'); expect(controller.state.message).toContain('out of memory');
  });
  it('uses the configured timeout and terminates a timed-out process', async () => {
    const { controller, children } = fixture({ waitForHealth: async () => false, timeoutMs: 90000 });
    const state = await controller.start({}); expect(state.status).toBe('failed'); expect(state.message).toContain('90 秒'); expect(children[0].exitCode).toBe(0);
  });
  it('redacts --api-key in the published command snapshot while passing raw args to spawn', async () => {
    let spawnedArgs = [];
    const { controller } = fixture({
      prepare: async () => ({
        executable: 'llama-server.exe',
        args: ['-m', 'a.gguf', '--api-key', 'super-secret-token', '--host', '0.0.0.0', '--port', '8080'],
        endpoint: 'http://0.0.0.0:8080',
        probeEndpoint: 'http://127.0.0.1:8080',
        preset: { modelPath: 'a.gguf', apiKey: 'super-secret-token' },
      }),
      spawn: (_exe, args) => { spawnedArgs = args; return fakeProcess(10); },
      formatCommand: (exe, args) => `${exe} ${args.join(' ')}`,
    });
    const state = await controller.start({});
    expect(spawnedArgs).toContain('super-secret-token');
    expect(state.command).not.toContain('super-secret-token');
    expect(state.command).toContain('--api-key <API_KEY>');
    expect(state.preset.apiKey).toBe('<configured>');
    await controller.stop();
  });
});
