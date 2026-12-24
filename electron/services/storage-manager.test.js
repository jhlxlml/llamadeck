import fs from 'fs';
import os from 'os';
import path from 'path';
import { describe, expect, it } from 'vitest';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const { inspectStorage, cleanStorage } = require('./storage-manager.cjs');

describe('storage-manager', () => {
  it('inspects portable data categories and cleans selected targets without touching core config or models', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'llamadeck-storage-'));
    const dataRoot = path.join(tmp, 'LlamaDeck-data');
    const modelsDir = path.join(tmp, 'models');
    fs.mkdirSync(path.join(dataRoot, 'logs'), { recursive: true });
    fs.mkdirSync(path.join(dataRoot, 'updates'), { recursive: true });
    fs.mkdirSync(path.join(dataRoot, 'electron-profile', 'Cache'), { recursive: true });
    fs.mkdirSync(path.join(dataRoot, 'electron-profile', 'Local Storage'), { recursive: true });
    fs.mkdirSync(modelsDir, { recursive: true });

    fs.writeFileSync(path.join(dataRoot, 'settings.json'), '{"language":"zh-CN"}');
    fs.writeFileSync(path.join(dataRoot, 'settings.json.backup'), '{"language":"zh-CN"}');
    fs.writeFileSync(path.join(dataRoot, 'benchmarks.json'), '[{"id":"1"}]');
    fs.writeFileSync(path.join(dataRoot, 'logs', 'server.log'), 'x'.repeat(2048));
    fs.writeFileSync(path.join(dataRoot, 'updates', 'update.zip'), 'u'.repeat(4096));
    fs.writeFileSync(path.join(dataRoot, 'electron-profile', 'Cache', 'f_001'), 'c'.repeat(3072));
    fs.writeFileSync(path.join(dataRoot, 'electron-profile', 'Local Storage', 'keep.ldb'), 'k'.repeat(512));
    fs.writeFileSync(path.join(modelsDir, 'demo.gguf'), 'm'.repeat(8192));
    fs.writeFileSync(path.join(modelsDir, 'broken.gguf.part'), 'p'.repeat(1024));

    const before = await inspectStorage({ dataRoot, modelDirectories: [modelsDir] });
    const byId = Object.fromEntries(before.items.map((item) => [item.id, item]));
    expect(byId.logs.bytes).toBe(2048);
    expect(byId.updates.bytes).toBe(4096);
    expect(byId.cache.bytes).toBe(3072);
    expect(byId.partFiles.bytes).toBe(1024);
    expect(byId.backups.bytes).toBeGreaterThan(0);
    expect(byId.benchmarks.bytes).toBeGreaterThan(0);
    expect(before.modelsSummary.bytes).toBe(8192);
    expect(before.modelsSummary.files).toBe(1);
    expect(before.cleanableBytes).toBeGreaterThanOrEqual(2048 + 4096 + 3072 + 1024);

    // Attempt to clean all cleanable targets + an ignored non-cleanable target ('config')
    const cleaned = await cleanStorage({
      dataRoot,
      modelDirectories: [modelsDir],
      targets: ['logs', 'cache', 'updates', 'partFiles', 'benchmarks', 'backups', 'config'],
    });
    expect(cleaned.cleanedTargets).not.toContain('config');
    expect(cleaned.freedBytes).toBeGreaterThanOrEqual(2048 + 4096 + 3072 + 1024);

    // Core config, Local Storage, and actual .gguf models must remain intact
    expect(fs.existsSync(path.join(dataRoot, 'settings.json'))).toBe(true);
    expect(fs.existsSync(path.join(dataRoot, 'electron-profile', 'Local Storage', 'keep.ldb'))).toBe(true);
    expect(fs.existsSync(path.join(modelsDir, 'demo.gguf'))).toBe(true);

    // Cleaned items must be gone
    expect(fs.existsSync(path.join(dataRoot, 'logs', 'server.log'))).toBe(false);
    expect(fs.existsSync(path.join(dataRoot, 'updates', 'update.zip'))).toBe(false);
    expect(fs.existsSync(path.join(dataRoot, 'electron-profile', 'Cache', 'f_001'))).toBe(false);
    expect(fs.existsSync(path.join(modelsDir, 'broken.gguf.part'))).toBe(false);
    expect(fs.existsSync(path.join(dataRoot, 'settings.json.backup'))).toBe(false);
    expect(fs.existsSync(path.join(dataRoot, 'benchmarks.json'))).toBe(false);

    fs.rmSync(tmp, { recursive: true, force: true });
  });
});
