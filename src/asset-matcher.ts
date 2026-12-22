import type { Asset, Model } from './types';

const NOISE_TOKENS = new Set([
  'gguf',
  'mmproj',
  'vision',
  'proj',
  'projector',
  'clip',
  'model',
  'dflash',
  'dflash2',
  'draft',
  'speculative',
  'eagle',
  'eagle3',
  'mtp',
  'dspark',
  'ud',
  'imatrix',
  'bf16',
  'f16',
  'f32',
  'fp16',
  'fp32',
  'fp8',
]);

const QUANT_PATTERN = /^(?:i?q\d(?:_[a-z0-9]+)*|tq\d(?:_\d)?|mxfp\d(?:_[a-z0-9]+)?|nvfp\d|f16|f32|bf16|fp16|fp32|fp8|xl|xs|s|m|l)$/i;
const SIZE_PATTERN = /^\d+(?:\.\d+)?[bm]$/i;

function baseName(filePath: string): string {
  return filePath.split(/[\\/]/).pop() || filePath;
}

function dirName(filePath: string): string {
  return filePath.replace(/[\\/][^\\/]+$/, '').toLowerCase();
}

export function extractIdentityTokens(filePath: string): { tokens: string[]; sizes: string[] } {
  const cleaned = baseName(filePath)
    .toLowerCase()
    .replace(/\.(?:gguf|mmproj)$/i, '')
    .replace(/-\d{5}-of-\d{5}$/i, '')
    .replace(/(?:^|[-_.])(?:ud[-_])?(?:i?q\d(?:_[a-z0-9]+)*|tq\d_\d|mxfp4_moe|nvfp4|bf16|f16|f32)(?=$|[-_.])/gi, '');

  const raw = cleaned.split(/[-_.\s]+/).filter(Boolean);
  const tokens: string[] = [];
  const sizes: string[] = [];

  for (const tok of raw) {
    if (NOISE_TOKENS.has(tok) || QUANT_PATTERN.test(tok)) continue;
    if (SIZE_PATTERN.test(tok)) {
      sizes.push(tok);
    }
    tokens.push(tok);
  }
  return { tokens: [...new Set(tokens)], sizes: [...new Set(sizes)] };
}

function scoreAssetMatch(modelPath: string, assetPath: string, modelsInSameDir: number): number {
  const sameDir = dirName(modelPath) === dirName(assetPath);
  if (!sameDir) return 0;

  const modelId = extractIdentityTokens(modelPath);
  const assetId = extractIdentityTokens(assetPath);

  // Generic filename like "mmproj-F16.gguf": only match if this folder is dedicated to a single primary model.
  if (assetId.tokens.length === 0) {
    return modelsInSameDir === 1 ? 10 : 0;
  }

  // If both specify parameter sizes (e.g. 30b vs 8b), they must agree.
  if (modelId.sizes.length > 0 && assetId.sizes.length > 0) {
    const sizeMatch = assetId.sizes.some((s) => modelId.sizes.includes(s));
    if (!sizeMatch) return 0;
  }

  const modelSet = new Set(modelId.tokens);
  const overlap = assetId.tokens.filter((tok) => modelSet.has(tok));
  if (overlap.length === 0) return 0;

  // Require strong overlap: either all asset identity tokens appear in the model name,
  // or at least 2 tokens match with >= 60% coverage of the asset's identity tokens.
  const coverage = overlap.length / assetId.tokens.length;
  if (coverage < 0.6) return 0;
  if (assetId.tokens.length >= 2 && overlap.length < 2) return 0;

  return Math.round(coverage * 100) + overlap.length * 10;
}

export function findMatchingMmproj(
  selectedModel: Model | undefined,
  assets: Asset[],
  primaryModels: Model[],
): Asset | undefined {
  if (!selectedModel) return undefined;
  const targetDir = dirName(selectedModel.path);
  const modelsInSameDir = primaryModels.filter((m) => dirName(m.path) === targetDir).length;

  let best: { asset: Asset; score: number } | null = null;
  for (const asset of assets) {
    if (asset.kind !== 'mmproj') continue;
    const score = scoreAssetMatch(selectedModel.path, asset.path, modelsInSameDir);
    if (score > 0 && (!best || score > best.score)) {
      best = { asset, score };
    }
  }
  return best?.asset;
}

export function findMatchingDflash(
  selectedModel: Model | undefined,
  draftModels: Model[],
  primaryModels: Model[],
): Model | undefined {
  if (!selectedModel) return undefined;
  const targetDir = dirName(selectedModel.path);
  const modelsInSameDir = primaryModels.filter((m) => dirName(m.path) === targetDir).length;

  let best: { draft: Model; score: number } | null = null;
  for (const draft of draftModels) {
    if (!/(?:^|[-_.])dflash/i.test(draft.name)) continue;
    const score = scoreAssetMatch(selectedModel.path, draft.path, modelsInSameDir);
    if (score > 0 && (!best || score > best.score)) {
      best = { draft, score };
    }
  }
  return best?.draft;
}

const FAMILY_STOP_TOKENS = new Set([
  'lora',
  'adapter',
  'uncensored',
  'instruct',
  'chat',
  'it',
  'base',
  'abliterated',
  'heretic',
  'thinking',
]);

export type ModelFamilyGroup = {
  key: string;
  label: string;
  models: Model[];
  totalSize: number;
};

export function getModelFamilyKey(model: Pick<Model, 'name' | 'path'>): { key: string; label: string } {
  const { tokens } = extractIdentityTokens(model.path || model.name);
  const core: string[] = [];
  for (const tok of tokens) {
    if (FAMILY_STOP_TOKENS.has(tok)) continue;
    core.push(tok);
    if (SIZE_PATTERN.test(tok) && core.length >= 2) break;
    if (core.length >= 4) break;
  }
  const picked = core.length > 0 ? core : tokens.slice(0, 3);
  if (picked.length === 0) {
    const fallback = baseName(model.name || model.path).replace(/\.gguf$/i, '');
    return { key: fallback.toLowerCase(), label: fallback };
  }
  const key = picked.join('-');
  const label = picked
    .map((tok) => {
      if (SIZE_PATTERN.test(tok)) return tok.toUpperCase();
      if (/^\d+$/.test(tok)) return tok;
      return tok.charAt(0).toUpperCase() + tok.slice(1);
    })
    .join(' ');
  return { key, label };
}

const KIND_ORDER: Record<string, number> = { model: 0, draft: 1, mmproj: 2, lora: 3 };

export function groupModelsByFamily(models: Model[]): ModelFamilyGroup[] {
  const map = new Map<string, ModelFamilyGroup>();
  for (const model of models) {
    const { key, label } = getModelFamilyKey(model);
    let group = map.get(key);
    if (!group) {
      group = { key, label, models: [], totalSize: 0 };
      map.set(key, group);
    }
    group.models.push(model);
    group.totalSize += model.size || 0;
  }
  const groups = [...map.values()];
  for (const group of groups) {
    group.models.sort(
      (a, b) =>
        (KIND_ORDER[a.kind || 'model'] ?? 9) - (KIND_ORDER[b.kind || 'model'] ?? 9) ||
        Number(b.favorite) - Number(a.favorite) ||
        a.name.localeCompare(b.name),
    );
  }
  return groups;
}
