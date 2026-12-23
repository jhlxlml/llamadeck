import { describe, expect, it } from 'vitest';
import { resolveImportedPreset, sanitizePresetForExport } from './preset-import';
import type { Asset, Model, Preset } from '../types';

const basePreset: Preset = {
  id: 'p1',
  name: 'Muse Share',
  launchMode: 'single',
  modelPath: 'C:/Users/bob/models/Muse-Glimmer-1.5-30B-UD-Q4_K_XL.gguf',
  draftModelPath: 'C:/Users/bob/models/dflash-Muse-Glimmer-1.5-30B-Q4_K_M.gguf',
  mmprojPath: 'C:/Users/bob/models/mmproj-Muse-Glimmer-1.5-30B-Q4_K_M.gguf',
  loraPaths: ['C:/Users/bob/models/Muse-LoRA.gguf'],
  loraScales: { 'C:/Users/bob/models/Muse-LoRA.gguf': 0.75 },
  host: '127.0.0.1',
  port: 8080,
  apiKey: 'sk-private',
  contextSize: 65536,
  gpuLayers: -1,
  parallel: 1,
  temperature: 0.7,
  extraArgs: '',
  officialArgs: {},
};

const localModels: Model[] = [
  { path: 'D:/AI/models/Muse-Glimmer-1.5-30B-UD-Q4_K_XL.gguf', name: 'Muse-Glimmer-1.5-30B-UD-Q4_K_XL.gguf', size: 18e9, favorite: false },
];
const localDrafts: Model[] = [
  { path: 'D:/AI/models/dflash-Muse-Glimmer-1.5-30B-Q4_K_M.gguf', name: 'dflash-Muse-Glimmer-1.5-30B-Q4_K_M.gguf', kind: 'draft', size: 1e9, favorite: false },
];
const localAssets: Asset[] = [
  { path: 'D:/AI/models/mmproj-Muse-Glimmer-1.5-30B-Q4_K_M.gguf', name: 'mmproj-Muse-Glimmer-1.5-30B-Q4_K_M.gguf', kind: 'mmproj' },
  { path: 'D:/AI/models/Muse-LoRA.gguf', name: 'Muse-LoRA.gguf', kind: 'lora' },
];

describe('shareable preset export & local auto-matching import', () => {
  it('sanitizes apiKey and absolute paths for safe sharing', () => {
    const clean = sanitizePresetForExport(basePreset);
    expect(clean.apiKey).toBe('');
    expect(clean.modelPath).toBe('Muse-Glimmer-1.5-30B-UD-Q4_K_XL.gguf');
    expect(clean.loraScales).toEqual({ 'Muse-LoRA.gguf': 0.75 });
  });

  it('auto-matches local GGUF, draft, mmproj, and LoRA by filename on import', () => {
    const shared = sanitizePresetForExport(basePreset);
    const { preset, matched, missing } = resolveImportedPreset(shared, localModels, localDrafts, localAssets, ['D:/AI/models']);
    expect(missing).toEqual([]);
    expect(matched).toHaveLength(4);
    expect(preset.modelPath).toBe('D:/AI/models/Muse-Glimmer-1.5-30B-UD-Q4_K_XL.gguf');
    expect(preset.draftModelPath).toBe('D:/AI/models/dflash-Muse-Glimmer-1.5-30B-Q4_K_M.gguf');
    expect(preset.mmprojPath).toBe('D:/AI/models/mmproj-Muse-Glimmer-1.5-30B-Q4_K_M.gguf');
    expect(preset.loraScales).toEqual({ 'D:/AI/models/Muse-LoRA.gguf': 0.75 });
  });
});
