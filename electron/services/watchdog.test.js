import { describe, expect, it, vi } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { createWatchdog } = require('./watchdog.cjs');

describe('watchdog service', () => {
  it('restarts a crashed server with exponential backoff up to maxRetries', () => {
    const restarts = [];
    const notifications = [];
    const timers = [];
    let clock = 1000;
    const wd = createWatchdog({
      maxRetries: 2,
      delaysMs: [2000, 5000],
      now: () => clock,
      schedule: (fn, ms) => {
        timers.push({ fn, ms });
        return timers.length;
      },
      cancel: () => {},
      onRestart: (input) => restarts.push(input),
      onNotify: (n) => notifications.push(n),
    });

    const launchInput = { preset: { id: 'p1', name: 'Qwen' }, engine: { id: 'e1' } };
    wd.recordStart(launchInput);
    wd.handleState({ status: 'ready', endpoint: 'http://127.0.0.1:8080', preset: launchInput.preset }, { autoRestart: true, notifications: true });
    expect(notifications).toHaveLength(1);

    // Crash 1
    wd.handleState({ status: 'failed', message: 'segfault', preset: launchInput.preset }, { autoRestart: true, notifications: true });
    expect(timers).toHaveLength(1);
    expect(timers[0].ms).toBe(2000);
    timers[0].fn();
    expect(restarts).toHaveLength(1);

    // Becomes ready again, then Crash 2
    clock += 10000;
    wd.handleState({ status: 'ready', endpoint: 'http://127.0.0.1:8080', preset: launchInput.preset }, { autoRestart: true, notifications: true });
    wd.handleState({ status: 'failed', message: 'oom', preset: launchInput.preset }, { autoRestart: true, notifications: true });
    expect(timers).toHaveLength(2);
    expect(timers[1].ms).toBe(5000);
    timers[1].fn();
    expect(restarts).toHaveLength(2);

    // Crash 3 exceeds maxRetries (2)
    clock += 10000;
    wd.handleState({ status: 'ready', endpoint: 'http://127.0.0.1:8080', preset: launchInput.preset }, { autoRestart: true, notifications: true });
    wd.handleState({ status: 'failed', message: 'oom again', preset: launchInput.preset }, { autoRestart: true, notifications: true });
    expect(timers).toHaveLength(2);
  });

  it('does not auto-restart after manual stop', () => {
    const onRestart = vi.fn();
    const wd = createWatchdog({
      schedule: (fn) => {
        fn();
        return 1;
      },
      onRestart,
    });
    const launchInput = { preset: { id: 'p1', name: 'Qwen' }, engine: { id: 'e1' } };
    wd.recordStart(launchInput);
    wd.handleState({ status: 'ready', preset: launchInput.preset }, { autoRestart: true });
    wd.recordManualStop();
    wd.handleState({ status: 'failed', message: 'killed', preset: launchInput.preset }, { autoRestart: true });
    expect(onRestart).not.toHaveBeenCalled();
  });
});
