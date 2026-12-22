import { describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { diagnose } = require('./startup-diagnostics.cjs');

describe('startup-diagnostics modern llama.cpp rules', () => {
  it('diagnoses unsupported mmproj projector types', () => {
    const res = diagnose('mtmd_init_from_file: error: load_hparams: unknown projector type: muse-glimmer-1.5');
    expect(res.code).toBe('model');
    expect(res.title).toContain('mmproj');
  });

  it('diagnoses V-cache quantization missing flash attention', () => {
    const res = diagnose('V cache quantization requires flash_attn');
    expect(res.code).toBe('parameter');
    expect(res.action).toContain('--flash-attn');
  });

  it('diagnoses DFlash / speculative draft failures', () => {
    const res = diagnose('failed to load dflash draft model');
    expect(res.code).toBe('model');
    expect(res.title).toContain('DFlash');
  });
});
