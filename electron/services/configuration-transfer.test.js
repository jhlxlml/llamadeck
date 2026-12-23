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
  it('sanitizes apiKey and strips absolute local paths when sanitize option is enabled', () => {
    const result = preparePresetExport(
      {
        id: 'share1',
        name: 'Muse Share',
        apiKey: 'sk-secret-123',
        modelsDir: 'D:\\Users\\alice\\models',
        modelPath: 'D:\\Users\\alice\\models\\Muse-30B-Q4_K_M.gguf',
        mmprojPath: 'D:\\Users\\alice\\models\\mmproj-Muse-30B.gguf',
        draftModelPath: 'D:\\Users\\alice\\models\\dflash-Muse-30B.gguf',
        loraPaths: ['D:\\Users\\alice\\models\\lora-a.gguf'],
        loraScales: { 'D:\\Users\\alice\\models\\lora-a.gguf': 0.8 },
      },
      { sanitize: true },
    );
    const parsed = JSON.parse(result.content);
    expect(parsed.apiKey).toBe('');
    expect(parsed.modelsDir).toBe('');
    expect(parsed.modelPath).toBe('Muse-30B-Q4_K_M.gguf');
    expect(parsed.mmprojPath).toBe('mmproj-Muse-30B.gguf');
    expect(parsed.draftModelPath).toBe('dflash-Muse-30B.gguf');
    expect(parsed.loraPaths).toEqual(['lora-a.gguf']);
    expect(parsed.loraScales).toEqual({ 'lora-a.gguf': 0.8 });
    expect('engineId' in parsed).toBe(false);
  });
});
