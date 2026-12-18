import { describe, expect, it } from 'vitest';
import { preparePresetExport } from './configuration-transfer.cjs';
describe('single preset transfer', () => {
  it('normalizes exported records and keeps the suggested filename inside the save directory', () => {
    const result = preparePresetExport({ id: 'test', name: '../../a:b\\c', apiKey: 'secret', officialArgs: {} });
    expect(result.filename).not.toMatch(/[\\/:]/); expect(JSON.parse(result.content).apiKey).toBe('secret'); expect(JSON.parse(result.content).port).toBe(8080);
    expect(preparePresetExport({ id: 'test', name: 'CON' }).filename).toBe('_CON.json');
  });
  it('rejects malformed numeric configuration before opening the export dialog', () => {
    expect(() => preparePresetExport({ id: 'test', temperature: null })).toThrow();
  });
});
