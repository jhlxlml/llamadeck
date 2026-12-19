import { describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import path from 'node:path';

const require = createRequire(import.meta.url);
const { isValidRepoId, detectQuant, safeFilePath, groupShardFiles } = require('./model-downloader.cjs');

describe('model-downloader helpers', () => {
  it('validates HuggingFace repo IDs strictly', () => {
    expect(isValidRepoId('bartowski/Qwen2.5-7B-Instruct-GGUF')).toBe(true);
    expect(isValidRepoId('unsloth/DeepSeek-R1-Distill-Qwen-14B-GGUF')).toBe(true);
    expect(isValidRepoId('../evil/path')).toBe(false);
    expect(isValidRepoId('no-slash')).toBe(false);
    expect(isValidRepoId('a/b/c')).toBe(false);
  });

  it('detects quantization tags from GGUF filenames', () => {
    expect(detectQuant('Qwen2.5-7B-Instruct-Q4_K_M.gguf')).toBe('Q4_K_M');
    expect(detectQuant('model-IQ4_XS.gguf')).toBe('IQ4_XS');
    expect(detectQuant('model-bf16.gguf')).toBe('BF16');
    expect(detectQuant('plain.gguf')).toBe('GGUF');
  });

  it('guards destination file paths inside targetDir', () => {
    const targetDir = path.resolve('D:/models');
    const { destFile } = safeFilePath(targetDir, 'bartowski/Qwen2.5-7B-GGUF', 'sub/Qwen2.5-Q4_K_M.gguf');
    expect(destFile.startsWith(targetDir)).toBe(true);
    expect(destFile.endsWith('Qwen2.5-Q4_K_M.gguf')).toBe(true);
    expect(() => safeFilePath(targetDir, 'bartowski/Qwen', 'evil.exe')).toThrow();
  });

  it('groups split GGUF shards into one downloadable queue bundle', () => {
    const grouped = groupShardFiles([
      { path: 'Q4/Qwen-Q4_K_M-00002-of-00002.gguf', filename: 'Qwen-Q4_K_M-00002-of-00002.gguf', quant: 'Q4_K_M', size: 2_000_000_000, sizeGB: 1.86, url: 'https://hf-mirror.com/a/2' },
      { path: 'Q4/Qwen-Q4_K_M-00001-of-00002.gguf', filename: 'Qwen-Q4_K_M-00001-of-00002.gguf', quant: 'Q4_K_M', size: 3_000_000_000, sizeGB: 2.79, url: 'https://hf-mirror.com/a/1' },
      { path: 'Qwen-Q8_0.gguf', filename: 'Qwen-Q8_0.gguf', quant: 'Q8_0', size: 8_000_000_000, sizeGB: 7.45, url: 'https://hf-mirror.com/a/q8' },
    ]);
    expect(grouped).toHaveLength(2);
    expect(grouped[0].filename).toBe('Qwen-Q4_K_M.gguf');
    expect(grouped[0].shardCount).toBe(2);
    expect(grouped[0].shards).toHaveLength(2);
    expect(grouped[0].shards[0].filename).toContain('00001-of-00002');
    expect(grouped[1].shardCount).toBe(1);
  });
});
