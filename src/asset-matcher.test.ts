import { describe, expect, it } from 'vitest';
import { findMatchingDflash, findMatchingMmproj } from './asset-matcher';
import type { Asset, Model } from './types';

const m1: Model = {
  path: 'D:/models/Muse-Glimmer-1.5-30B-UD-Q4_K_XL.gguf',
  name: 'Muse-Glimmer-1.5-30B-UD-Q4_K_XL.gguf',
  size: 18_000_000_000,
  favorite: false,
};

const m2: Model = {
  path: 'D:/models/Qwen3-8B-Instruct-Q4_K_M.gguf',
  name: 'Qwen3-8B-Instruct-Q4_K_M.gguf',
  size: 5_000_000_000,
  favorite: false,
};

const assets: Asset[] = [
  { path: 'D:/models/mmproj-Muse-Glimmer-1.5-30B-Q4_K_M.gguf', name: 'mmproj-Muse-Glimmer-1.5-30B-Q4_K_M.gguf', kind: 'mmproj' },
  { path: 'D:/models/mmproj-F16.gguf', name: 'mmproj-F16.gguf', kind: 'mmproj' },
];

const drafts: Model[] = [
  { path: 'D:/models/dflash-Muse-Glimmer-1.5-30B-Q4_K_M.gguf', name: 'dflash-Muse-Glimmer-1.5-30B-Q4_K_M.gguf', kind: 'draft', size: 1_000_000_000, favorite: false },
];

describe('model-aware mmproj & dflash matcher', () => {
  it('matches mmproj and dflash belonging to the selected model', () => {
    expect(findMatchingMmproj(m1, assets, [m1, m2])?.name).toBe('mmproj-Muse-Glimmer-1.5-30B-Q4_K_M.gguf');
    expect(findMatchingDflash(m1, drafts, [m1, m2])?.name).toBe('dflash-Muse-Glimmer-1.5-30B-Q4_K_M.gguf');
  });

  it('does NOT recommend an unrelated mmproj or dflash in a shared multi-model folder', () => {
    expect(findMatchingMmproj(m2, assets, [m1, m2])).toBeUndefined();
    expect(findMatchingDflash(m2, drafts, [m1, m2])).toBeUndefined();
  });

  it('matches generic mmproj-F16.gguf only when the folder is dedicated to one model', () => {
    const dedicatedModel: Model = { path: 'D:/models/gemma-vl/gemma-3-12b-Q4_K_M.gguf', name: 'gemma-3-12b-Q4_K_M.gguf', size: 7_000_000_000, favorite: false };
    const dedicatedAsset: Asset = { path: 'D:/models/gemma-vl/mmproj-F16.gguf', name: 'mmproj-F16.gguf', kind: 'mmproj' };
    expect(findMatchingMmproj(dedicatedModel, [dedicatedAsset], [dedicatedModel])?.name).toBe('mmproj-F16.gguf');
  });
});
