import { describe, expect, it } from 'vitest';
import { commonOfficialOptions } from './official-options';

describe('official parameter ordering', () => {
  it('places high-frequency performance settings before sampling and reasoning settings', () => {
    const flags = commonOfficialOptions.map((item) => item.flag);
    expect(flags.indexOf('--flash-attn')).toBeLessThan(flags.indexOf('--batch-size'));
    expect(flags.indexOf('--batch-size')).toBeLessThan(flags.indexOf('--top-p'));
    expect(flags.indexOf('--top-p')).toBeLessThan(flags.indexOf('--reasoning'));
  });

  it('does not duplicate context and GPU parameters owned by the primary launch form', () => {
    const flags = commonOfficialOptions.map((item) => item.flag);
    expect(flags).not.toContain('--ctx-size');
    expect(flags).not.toContain('--gpu-layers');
  });
});
