import { describe, expect, it, vi } from 'vitest';
import { createQuitGuard } from './quit-guard.cjs';
function fixture(overrides = {}) { const callbacks = { isDirty: () => true, confirm: vi.fn(async () => false), stop: vi.fn(async () => {}), flush: vi.fn(async () => {}), quit: vi.fn(), onError: vi.fn(), ...overrides }; return { guard: createQuitGuard(callbacks), ...callbacks }; }
describe('unsaved changes and application exit', () => {
  it('does not stop the service or close the window when the user returns to editing', async () => {
    const { guard, stop, quit } = fixture(); expect(await guard.request()).toBe(false); expect(stop).not.toHaveBeenCalled(); expect(quit).not.toHaveBeenCalled(); expect(guard.approved).toBe(false);
  });
  it('confirms only once and stops before flushing and quitting', async () => {
    const calls = []; let release; const confirmation = new Promise(resolve => { release = resolve; });
    const { guard, confirm } = fixture({ confirm: vi.fn(() => confirmation), stop: async () => { calls.push('stop'); }, flush: async () => { calls.push('flush'); }, quit: () => { calls.push('quit'); } });
    const first = guard.request(), second = guard.request(); expect(first).toBe(second); release(true); expect(await first).toBe(true); expect(confirm).toHaveBeenCalledOnce(); expect(calls).toEqual(['stop', 'flush', 'quit']); expect(guard.approved).toBe(true);
  });
  it('keeps the window open and permits a retry if stopping fails', async () => {
    const stop = vi.fn().mockRejectedValueOnce(Error('still running')).mockResolvedValue(undefined), { guard, quit, onError } = fixture({ isDirty: () => false, stop });
    expect(await guard.request()).toBe(false); expect(quit).not.toHaveBeenCalled(); expect(onError).toHaveBeenCalledOnce(); expect(await guard.request()).toBe(true); expect(quit).toHaveBeenCalledOnce();
  });
});
