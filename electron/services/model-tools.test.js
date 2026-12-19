import { describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import path from 'node:path';

const require = createRequire(import.meta.url);
const { buildQuantizeOutputPath, buildMergeOutputPath } = require('./model-tools.cjs');

describe('model-tools helpers', () => {
  it('builds clean quantized output filenames', () => {
    const out = buildQuantizeOutputPath('D:/Models/Qwen2.5-7B-F16.gguf', 'Q4_K_M');
    expect(path.basename(out)).toBe('Qwen2.5-7B-Q4_K_M.gguf');
    expect(() => buildQuantizeOutputPath('D:/Models/a.gguf', 'INVALID')).toThrow();
  });

  it('builds merged shard output filenames', () => {
    const out = buildMergeOutputPath('D:/Models/Qwen-72B-Q4_K_M-00001-of-00008.gguf');
    expect(path.basename(out)).toBe('Qwen-72B-Q4_K_M-merged.gguf');
  });
});
