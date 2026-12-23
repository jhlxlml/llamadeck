import type { Asset, Model, Preset } from '../types';
import { extractIdentityTokens } from '../asset-matcher';

const normPath = (p: string) => p.replace(/[\\/]+/g, '/').toLowerCase();
const baseName = (p: string) => p.split(/[\\/]/).pop() || p;

export function sanitizePresetForExport(preset: Preset): Preset {
  const loraPaths = (preset.loraPaths || []).map(baseName).filter(Boolean);
  const loraScales = Object.fromEntries(
    Object.entries(preset.loraScales || {})
      .map(([k, v]) => [baseName(k), v] as const)
      .filter(([k]) => Boolean(k)),
  );
  return {
    ...preset,
    engineId: undefined,
    apiKey: '',
    modelsDir: '',
    modelPath: preset.modelPath ? baseName(preset.modelPath) : '',
    draftModelPath: preset.draftModelPath ? baseName(preset.draftModelPath) : '',
    mmprojPath: preset.mmprojPath ? baseName(preset.mmprojPath) : '',
    loraPaths,
    loraScales,
  };
}

function findLocalFile<T extends { path: string; name: string }>(
  target: string | undefined,
  candidates: T[],
  allowFuzzy = false,
): T | undefined {
  if (!target?.trim()) return undefined;
  const targetNorm = normPath(target);
  const exact = candidates.find((c) => normPath(c.path) === targetNorm);
  if (exact) return exact;

  const targetBase = baseName(target).toLowerCase();
  const byName = candidates.find((c) => baseName(c.path).toLowerCase() === targetBase || c.name.toLowerCase() === targetBase);
  if (byName) return byName;

  if (!allowFuzzy) return undefined;
  const want = extractIdentityTokens(target);
  if (want.tokens.length < 2) return undefined;
  let best: { item: T; score: number } | null = null;
  for (const item of candidates) {
    const have = extractIdentityTokens(item.path);
    if (want.sizes.length && have.sizes.length && !want.sizes.some((s) => have.sizes.includes(s))) continue;
    const haveSet = new Set(have.tokens);
    const overlap = want.tokens.filter((t) => haveSet.has(t)).length;
    const coverage = overlap / want.tokens.length;
    if (coverage >= 0.75 && overlap >= 2) {
      const score = coverage * 100 + overlap * 10;
      if (!best || score > best.score) best = { item, score };
    }
  }
  return best?.item;
}

export function resolveImportedPreset(
  imported: Preset,
  primaryModels: Model[],
  draftModels: Model[],
  assets: Asset[],
  directories: string[],
): { preset: Preset; matched: string[]; missing: string[] } {
  const matched: string[] = [];
  const missing: string[] = [];
  const next: Preset = { ...imported, engineId: undefined };

  if (next.launchMode === 'router') {
    if (next.modelsDir) {
      const dirNorm = normPath(next.modelsDir).replace(/\/$/, '');
      const foundDir = directories.find((d) => normPath(d).replace(/\/$/, '') === dirNorm);
      next.modelsDir = foundDir || directories[0] || '';
    } else if (directories[0]) {
      next.modelsDir = directories[0];
    }
  } else if (next.modelPath) {
    const found = findLocalFile(next.modelPath, primaryModels, true);
    if (found) {
      next.modelPath = found.path;
      matched.push(found.name);
    } else {
      missing.push(baseName(next.modelPath));
    }
  }

  if (next.draftModelPath) {
    const found = findLocalFile(next.draftModelPath, draftModels, false);
    if (found) {
      next.draftModelPath = found.path;
      matched.push(found.name);
    } else {
      missing.push(baseName(next.draftModelPath));
    }
  }

  if (next.mmprojPath) {
    const found = findLocalFile(next.mmprojPath, assets.filter((a) => a.kind === 'mmproj'), false);
    if (found) {
      next.mmprojPath = found.path;
      matched.push(found.name);
    } else {
      missing.push(baseName(next.mmprojPath));
    }
  }

  if (Array.isArray(next.loraPaths) && next.loraPaths.length > 0) {
    const loras = assets.filter((a) => a.kind === 'lora');
    const resolvedLoras: string[] = [];
    const nextScales: Record<string, number> = {};
    for (const lp of next.loraPaths) {
      const found = findLocalFile(lp, loras, false);
      const scale = next.loraScales?.[lp] ?? next.loraScales?.[baseName(lp)];
      if (found) {
        resolvedLoras.push(found.path);
        if (typeof scale === 'number') nextScales[found.path] = scale;
        matched.push(found.name);
      } else {
        resolvedLoras.push(lp);
        if (typeof scale === 'number') nextScales[lp] = scale;
        missing.push(baseName(lp));
      }
    }
    next.loraPaths = resolvedLoras;
    next.loraScales = nextScales;
  }

  return { preset: next, matched, missing };
}
