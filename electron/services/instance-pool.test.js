import { EventEmitter } from 'node:events';
import { describe, expect, it } from 'vitest';
import { ServerController } from './server-controller.cjs';
import { InstancePool } from './instance-pool.cjs';
import { diagnose } from './startup-diagnostics.cjs';

function fakeProcess(pid) {
  const child = new EventEmitter();
  Object.assign(child, { pid, stdout: new EventEmitter(), stderr: new EventEmitter(), exitCode: null, signalCode: null });
  return child;
}

function makePool() {
  let pid = 100;
  return new InstancePool(
    () =>
      new ServerController({
        prepare: async (input) => ({
          executable: 'mock',
          args: [],
          endpoint: `http://127.0.0.1:${input.preset.port}`,
          probeEndpoint: `http://127.0.0.1:${input.preset.port}`,
          preset: input.preset,
        }),
        spawn: () => fakeProcess(++pid),
        waitForHealth: async () => true,
        terminate: async (child) => {
          child.exitCode = 0;
          child.emit('exit', 0);
        },
        formatCommand: () => 'mock',
        diagnose,
      }),
  );
}

describe('multi-instance pool', () => {
  it('runs multiple presets on different ports simultaneously and blocks port collisions', async () => {
    const pool = makePool();
    await pool.start({ preset: { id: 'chat', name: 'Chat', port: 8080 } });
    await pool.start({ preset: { id: 'embed', name: 'Embed', port: 8081 } });

    expect(pool.runningCount()).toBe(2);
    expect(pool.snapshot().activeId).toBe('embed');

    await expect(pool.start({ preset: { id: 'rerank', name: 'Rerank', port: 8080 } })).rejects.toThrow(/8080/);

    pool.select('chat');
    expect(pool.activeState().preset.name).toBe('Chat');

    await pool.stop('chat');
    expect(pool.runningCount()).toBe(1);
    expect(pool.snapshot().activeId).toBe('embed');

    await pool.stopAll();
    expect(pool.runningCount()).toBe(0);
  });
});
