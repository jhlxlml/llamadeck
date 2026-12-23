import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createConfigStore, normalizeSettings, normalizePresets, portableRoot } from './config-store.cjs';
const dirs = [];
afterEach(() => { for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true }); });
function fixture() { const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'llamadeck-config-test-')); dirs.push(dir); return { dir, store: createConfigStore(dir) }; }
describe('portable config safety', () => {
  it('does not allow spread values to undo type normalization', () => {
    expect(normalizeSettings({ favorites: null, engines: 'bad', modelDirectories: [null, 2, 'D:\\Models'], language: 1 }).favorites).toEqual([]);
    expect(() => normalizeSettings(null)).toThrow();
    expect(() => normalizePresets([{ id: 'x', temperature: 'invalid' }])).toThrow();
  });
  it('loads a backup without modifying either file and preserves it on restore', () => {
    const { dir, store } = fixture();
    store.write('settings.json', { themeColor: 'blue' }); store.write('settings.json', { themeColor: 'rose' });
    fs.writeFileSync(path.join(dir, 'settings.json'), '{invalid');
    const backup = fs.readFileSync(path.join(dir, 'settings.json.backup'), 'utf8');
    expect(store.read('settings.json', {}).themeColor).toBe('blue');
    expect(fs.readFileSync(path.join(dir, 'settings.json'), 'utf8')).toBe('{invalid');
    store.restore('settings.json');
    expect(fs.readFileSync(path.join(dir, 'settings.json.backup'), 'utf8')).toBe(backup);
  });
  it('writes empty preset lists, not stale records', () => { const { store } = fixture(); store.write('presets.json', [{ id: 'p' }]); store.write('presets.json', []); expect(store.read('presets.json', [])).toEqual([]); });
  it('omits engineId from saved presets and keeps activeEngineId in settings', () => {
    const { store } = fixture();
    const saved = store.write('presets.json', [{ id: 'p1', name: 'Model A', engineId: 'eng-123' }]);
    expect('engineId' in saved[0]).toBe(false);
    expect(store.write('settings.json', { activeEngineId: 'eng-123' }).activeEngineId).toBe('eng-123');
  });
  it('uses the outer portable EXE directory instead of its extraction directory', () => {
    const result = portableRoot({ packaged: true, executable: path.join(os.tmpdir(), 'extract', 'app.exe'), env: { PORTABLE_EXECUTABLE_DIR: 'D:\\Portable' } });
    expect(result).toBe(path.join('D:\\Portable', 'LlamaDeck-data'));
  });
});
