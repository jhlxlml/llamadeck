import { describe, expect, it } from 'vitest';
import { serviceStatus } from './runtime-status';
describe('service availability presentation', () => {
  it('keeps process status separate from degraded HTTP health', () => {
    expect(serviceStatus({ status: 'ready', health: { status: 'degraded' }, pid: 1 })).toEqual({ className: 'degraded', label: '服务无响应' });
    expect(serviceStatus({ status: 'ready', health: { status: 'healthy' } }).label).toBe('运行中');
    expect(serviceStatus({ status: 'failed', health: { status: 'healthy' } }).label).toBe('运行失败');
  });
});
