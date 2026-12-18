import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Worker } from 'node:worker_threads';
import { afterEach, describe, expect, it } from 'vitest';

const temporaryDirectories = [];

function scan(mode, directory) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(path.join(__dirname, 'model-scan-worker.cjs'), {
      workerData: { mode, directories: Array.isArray(directory) ? directory : [directory], favorites: [] },
    });
    worker.once('message', resolve);
    worker.once('error', reject);
  });
}

afterEach(() => {
  for (const directory of temporaryDirectories.splice(0)) fs.rmSync(directory, { recursive: true, force: true });
});

describe('model asset scanner', () => {
  it('scans the root and deduplicates overlapping directories', async () => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'llamadeck-overlap-')); temporaryDirectories.push(directory);
    const child = path.join(directory, 'models'); fs.mkdirSync(child);
    fs.writeFileSync(path.join(directory, 'mmproj-vision.gguf'), 'GGUF'); fs.writeFileSync(path.join(child, 'gemma-268M-Q4_K_M.gguf'), 'GGUF');
    fs.writeFileSync(path.join(directory, 'unrelated.bin'), 'binary');
    const models = await scan('models', [directory, child]); expect(models).toHaveLength(2); expect(models.find(item => item.kind === 'model').parameterCount).toBe(.268);
    const assets = await scan('assets', directory); expect(assets.map(item => item.name)).toEqual(['mmproj-vision.gguf']);
  });
  it('separates main GGUFs from mmproj, LoRA, and draft assets', async () => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'llamadeck-scan-'));
    temporaryDirectories.push(directory);
    for (const name of ['Qwen3-14B-32K-Q4_K_M.gguf', 'mmproj-Qwen3-F16.gguf', 'adapter-model.safetensors', 'Qwen3-Eagle3-Q4.gguf']) {
      fs.writeFileSync(path.join(directory, name), 'GGUF');
    }

    const [models, assets] = await Promise.all([scan('models', directory), scan('assets', directory)]);
    expect(models.map((item) => [item.name, item.kind])).toEqual(expect.arrayContaining([
      ['Qwen3-14B-32K-Q4_K_M.gguf', 'model'],
      ['mmproj-Qwen3-F16.gguf', 'mmproj'],
      ['Qwen3-Eagle3-Q4.gguf', 'draft'],
    ]));
    const main = models.find((item) => item.name === 'Qwen3-14B-32K-Q4_K_M.gguf');
    expect(main.quantization).toBe('Q4_K_M');
    expect(main.parameterCount).toBe(14);
    expect(main.contextLength).toBe(32768);
    expect(assets.map((item) => [item.name, item.kind])).toEqual(expect.arrayContaining([
      ['mmproj-Qwen3-F16.gguf', 'mmproj'],
      ['adapter-model.safetensors', 'lora'],
      ['Qwen3-Eagle3-Q4.gguf', 'draft'],
    ]));
  });

  it('scans models and assets in a single pass and keeps valid results when one directory is missing', async () => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'llamadeck-all-'));
    temporaryDirectories.push(directory);
    fs.writeFileSync(path.join(directory, 'Llama-8B-Q4_K_M.gguf'), 'GGUF');
    fs.writeFileSync(path.join(directory, 'lora-style.safetensors'), 'data');

    const result = await scan('all', [directory, path.join(directory, 'does-not-exist')]);
    expect(result.models).toHaveLength(1);
    expect(result.models[0].name).toBe('Llama-8B-Q4_K_M.gguf');
    expect(result.assets).toHaveLength(1);
    expect(result.assets[0].name).toBe('lora-style.safetensors');
    expect(result.warnings).toHaveLength(1);
  });

  it('aggregates split GGUF shards into one model entry and detects missing shards', async () => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'llamadeck-shards-'));
    temporaryDirectories.push(directory);
    fs.writeFileSync(path.join(directory, 'DeepSeek-Q4_K_M-00001-of-00003.gguf'), Buffer.alloc(1024));
    fs.writeFileSync(path.join(directory, 'DeepSeek-Q4_K_M-00003-of-00003.gguf'), Buffer.alloc(2048));

    const result = await scan('all', directory);
    expect(result.models).toHaveLength(1);
    expect(result.models[0].name).toBe('DeepSeek-Q4_K_M-00001-of-00003.gguf');
    expect(result.models[0].size).toBe(3072);
    expect(result.models[0].shardCount).toBe(3);
    expect(result.models[0].foundShards).toBe(2);
    expect(result.models[0].missingShards).toEqual([2]);
  });
});
