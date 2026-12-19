const { parentPort, workerData } = require('worker_threads');
const fs = require('fs');
const path = require('path');
const { readGguf, checkGguf } = require('./services/gguf-reader.cjs');

const ignored = new Set(['node_modules', '.git', 'vendor', 'logs']);
const fileTypeLabels = {
  0: 'F32', 1: 'F16', 2: 'Q4_0', 3: 'Q4_1', 7: 'Q8_0', 8: 'Q5_0', 9: 'Q5_1',
  10: 'Q2_K', 11: 'Q3_K_S', 12: 'Q3_K_M', 13: 'Q3_K_L', 14: 'Q4_K_S', 15: 'Q4_K_M',
  16: 'Q5_K_S', 17: 'Q5_K_M', 18: 'Q6_K', 19: 'IQ2_XXS', 20: 'IQ2_XS', 21: 'Q2_K_S',
  22: 'IQ3_XS', 23: 'IQ3_XXS', 24: 'IQ1_S', 25: 'IQ4_NL', 26: 'IQ3_S', 27: 'IQ3_M',
  28: 'IQ2_S', 29: 'IQ2_M', 30: 'IQ4_XS', 31: 'IQ1_M', 32: 'BF16',
  36: 'TQ1_0', 37: 'TQ2_0', 38: 'MXFP4_MOE', 39: 'NVFP4', 40: 'Q1_0', 41: 'Q2_0',
};

function assetKind(file, metadata) {
  const name = path.basename(file).toLowerCase();
  const extension = path.extname(name);
  if (
    extension === '.mmproj' ||
    metadata['general.architecture'] === 'clip' ||
    metadata['general.type'] === 'mmproj' ||
    /(?:^|[-_.])(mmproj|vision[-_]?proj|projector|clip[-_]?model)(?:[-_.]|$)/.test(name)
  ) {
    return 'mmproj';
  }
  if (metadata['adapter.type'] === 'lora' || /(?:^|[-_.])(lora|adapter)(?:[-_.]|$)/.test(name)) {
    return 'lora';
  }
  if (
    extension === '.gguf' &&
    (metadata['general.type'] === 'mtp' ||
      metadata['general.type'] === 'dflash' ||
      String(metadata['general.architecture'] || '').toLowerCase().includes('dflash') ||
      /(?:^|[-_.])(draft|speculative|eagle\d*|mtp|dflash\d*|dflash[-_]?v\d+|dspark)(?:[-_.]|$)/.test(name))
  ) {
    return 'draft';
  }
  return extension === '.gguf' ? 'model' : undefined;
}

function sizeParameters(source) {
  const match = source.match(/(?:^|[-_.\s])(?:([0-9]+)x)?([0-9]+(?:\.[0-9]+)?)\s*([bmk])(?:[-_.\s]|$)/i);
  if (!match) return undefined;
  return Number(match[2]) * (match[1] ? Number(match[1]) : 1) * ({ b: 1, m: 0.001, k: 0.000001 })[match[3].toLowerCase()];
}

function parseShard(filename) {
  const match = filename.match(/^(.+)-(\d{5})-of-(\d{5})\.gguf$/i);
  if (!match) return null;
  const index = Number(match[2]);
  const total = Number(match[3]);
  if (!Number.isInteger(index) || !Number.isInteger(total) || total < 2 || index < 1 || index > total) return null;
  return { base: match[1], index, total };
}

function aggregateShards(rawModels) {
  const standalone = [];
  const groups = new Map();

  for (const model of rawModels) {
    const shard = parseShard(model.name);
    if (!shard) {
      standalone.push(model);
      continue;
    }
    const key = `${path.dirname(model.path).toLowerCase()}|${shard.base.toLowerCase()}|${shard.total}`;
    const list = groups.get(key) || [];
    list.push({ model, shard });
    groups.set(key, list);
  }

  for (const entries of groups.values()) {
    entries.sort((left, right) => left.shard.index - right.shard.index);
    const primary = entries[0].model;
    const total = entries[0].shard.total;
    const totalSize = entries.reduce((sum, entry) => sum + entry.model.size, 0);
    const present = new Set(entries.map((entry) => entry.shard.index));
    const missingShards = [];
    for (let index = 1; index <= total; index += 1) {
      if (!present.has(index)) missingShards.push(index);
    }
    standalone.push({
      ...primary,
      size: totalSize,
      estimatedMemoryMB: Math.ceil((totalSize / 1048576) * 1.2 + 4096 * 0.02),
      favorite: entries.some((entry) => entry.model.favorite),
      shardCount: total,
      foundShards: entries.length,
      ...(missingShards.length ? { missingShards } : {}),
    });
  }

  return standalone;
}

function scan() {
  const mode = workerData.mode || 'models';
  const wantModels = mode === 'models' || mode === 'all';
  const wantAssets = mode === 'assets' || mode === 'all';
  const models = [];
  const assets = [];
  const visited = new Set();
  const warnings = [];
  const favorites = new Set(workerData.favorites || []);
  const recentModels = workerData.recentModels || [];

  function visit(directory, depth = 0) {
    if (depth > 8) return;
    let real;
    let entries;
    try {
      real = fs.realpathSync(directory);
      if (visited.has(real.toLowerCase())) return;
      visited.add(real.toLowerCase());
      entries = fs.readdirSync(real, { withFileTypes: true });
    } catch (error) {
      warnings.push(`${directory}: ${error.message}`);
      return;
    }

    for (const item of entries) {
      const file = path.join(real, item.name);
      if (item.isDirectory() && !ignored.has(item.name.toLowerCase())) {
        visit(file, depth + 1);
        continue;
      }
      if (!item.isFile() || !/\.(gguf|mmproj|safetensors|bin)$/i.test(item.name)) continue;

      try {
        const isGguf = path.extname(file).toLowerCase() === '.gguf';
        const info = isGguf ? readGguf(file, { tensors: wantModels }) : { metadata: {} };
        const data = info.metadata;
        const kind = assetKind(file, data);
        if (!kind) continue;

        if (wantAssets && kind !== 'model') {
          assets.push({ path: file, name: item.name, kind });
        }

        if (!wantModels || !isGguf) continue;

        const stat = fs.statSync(file);
        const context = Object.entries(data).find(([key]) => /context_length$/.test(key))?.[1];
        const blockCount = Number(Object.entries(data).find(([key]) => /block_count$/.test(key))?.[1]) || undefined;
        const headCount = Number(Object.entries(data).find(([key]) => /attention\.head_count$/.test(key))?.[1]) || undefined;
        const kvHeads = Number(Object.entries(data).find(([key]) => /attention\.head_count_kv$/.test(key))?.[1]) || headCount;
        const embLength = Number(Object.entries(data).find(([key]) => /embedding_length$/.test(key))?.[1]) || undefined;
        const keyLength = Number(Object.entries(data).find(([key]) => /attention\.key_length$/.test(key))?.[1]) || undefined;
        const headDim = keyLength || (embLength && headCount ? Math.round(embLength / headCount) : undefined);
        const filenameContext = item.name.match(/(?:ctx|context|[-_.])([0-9]{2,6})k(?:[-_.]|$)/i);
        const quantMatch = item.name.match(/(?:^|[-_.\s])(q[1-8](?:_[a-z0-9]+){0,3}|iq[1-4](?:_[a-z0-9]+){0,3}|tq[12]_0|mxfp4|nvfp4|f16|f32|bf16)(?:[-_.\s]|$)/i);
        const parameters = Number(data['general.parameter_count']) || info.parameters;
        const parameterCount = parameters
          ? Math.round(parameters / 1e6) / 1000
          : sizeParameters(`${data['general.size_label'] || ''} ${item.name}`);
        const recentIndex = recentModels.indexOf(file);

        models.push({
          path: file,
          name: item.name,
          kind,
          size: stat.size,
          favorite: favorites.has(file),
          lastUsed: recentIndex < 0 ? undefined : Date.now() - recentIndex,
          architecture: data['general.architecture'],
          quantization: fileTypeLabels[data['general.file_type']] || quantMatch?.[1].toUpperCase(),
          contextLength: Number(context) || (filenameContext ? Number(filenameContext[1]) * 1024 : undefined),
          blockCount,
          kvHeads,
          headDim,
          parameterCount,
          estimatedMemoryMB: Math.ceil((stat.size / 1048576) * 1.2 + 4096 * 0.02),
          metadataError: info.error,
        });
      } catch (error) {
        warnings.push(`${file}: ${error.message}`);
      }
    }
  }

  for (const directory of workerData.directories || []) {
    visit(directory);
  }

  const aggregatedModels = aggregateShards(models);
  aggregatedModels.sort((left, right) => left.name.localeCompare(right.name));
  assets.sort((left, right) => left.name.localeCompare(right.name));

  if (mode === 'all') {
    return { models: aggregatedModels, assets, warnings };
  }
  if (warnings.length && !aggregatedModels.length && !assets.length) {
    throw Error(`扫描未完成，请检查目录权限：${warnings.slice(0, 3).join('\n')}`);
  }
  return mode === 'assets' ? assets : aggregatedModels;
}

parentPort.postMessage(workerData.mode === 'check' ? checkGguf(workerData.file) : scan());
