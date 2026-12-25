import type { HardwareSnapshot, Model, Preset } from './types';

export type MemoryEstimate = {
  weightMB: number;
  kvMB: number;
  overheadMB: number;
  totalMB: number;
  exactKv: boolean;
};

export type HardwareFitLevel = 'optimal' | 'tight' | 'offload' | 'oom' | 'unknown';

export type HardwareFit = {
  level: HardwareFitLevel;
  availVramMB: number;
  totalVramMB: number;
  freeRamMB: number;
  gpuSummary: string;
  label: string;
  advice: string;
};

export type AutoTuneResult = {
  preset: Preset;
  summary: string;
  reasons: string[];
};

const KV_BYTES_PER_ELEM: Record<string, number> = {
  f32: 4,
  f16: 2,
  bf16: 2,
  q8_0: 1.06,
  q5_1: 0.72,
  q5_0: 0.68,
  q4_1: 0.6,
  q4_0: 0.56,
  iq4_nl: 0.56,
};

export function kvBytesForType(type: string): number {
  const key = (type || 'f16').toLowerCase();
  if (key in KV_BYTES_PER_ELEM) return KV_BYTES_PER_ELEM[key];
  if (key.startsWith('q8')) return 1.06;
  if (key.startsWith('q5')) return 0.68;
  if (key.startsWith('q4') || key.startsWith('iq4')) return 0.56;
  return 2;
}

export function computeMemoryEstimate(
  model: Model | undefined,
  preset: Pick<Preset, 'contextSize' | 'parallel' | 'officialArgs'>,
  override?: { contextSize?: number; kType?: string; vType?: string },
): MemoryEstimate {
  if (!model) {
    return { weightMB: 0, kvMB: 0, overheadMB: 0, totalMB: 0, exactKv: false };
  }
  const kType = override?.kType ?? (preset.officialArgs['--cache-type-k']?.enabled ? preset.officialArgs['--cache-type-k'].value : 'f16');
  const vType = override?.vType ?? (preset.officialArgs['--cache-type-v']?.enabled ? preset.officialArgs['--cache-type-v'].value : 'f16');
  const ctx = Math.max(512, override?.contextSize ?? (preset.contextSize || 4096));
  const parallelSlots = preset.officialArgs['--parallel']?.enabled && preset.parallel > 0 ? preset.parallel : 1;
  const weightMB = Math.ceil(model.size / 1048576);
  const exactKv = Boolean(model.blockCount && model.kvHeads && model.headDim);
  const kvMB = exactKv
    ? Math.ceil(
        (model.blockCount! *
          model.kvHeads! *
          model.headDim! *
          ctx *
          (kvBytesForType(kType) + kvBytesForType(vType)) *
          parallelSlots) /
          1048576,
      )
    : Math.ceil(ctx * 0.04 * ((kvBytesForType(kType) + kvBytesForType(vType)) / 4) * parallelSlots);
  const overheadMB = 420;
  return {
    weightMB,
    kvMB,
    overheadMB,
    totalMB: weightMB + kvMB + overheadMB,
    exactKv,
  };
}

export function evaluateHardwareFit(estimate: MemoryEstimate, hardware: HardwareSnapshot | null): HardwareFit {
  if (!hardware || estimate.totalMB <= 0) {
    return {
      level: 'unknown',
      availVramMB: 0,
      totalVramMB: 0,
      freeRamMB: 0,
      gpuSummary: '',
      label: '',
      advice: '',
    };
  }
  const gpus = hardware.gpus || [];
  const totalVramMB = gpus.reduce((sum, gpu) => sum + Math.max(0, gpu.memTotalMB || 0), 0);
  const availVramMB = gpus.reduce((sum, gpu) => sum + Math.max(0, (gpu.memTotalMB || 0) - (gpu.memUsedMB || 0)), 0);
  const freeRamMB = Math.max(0, hardware.memory?.freeMB || 0);
  const gpuSummary =
    gpus.length === 1
      ? gpus[0].name
      : gpus.length > 1
        ? `${gpus.length}× GPU`
        : '仅 CPU';

  if (totalVramMB > 0) {
    if (estimate.totalMB <= availVramMB * 0.88) {
      return {
        level: 'optimal',
        availVramMB,
        totalVramMB,
        freeRamMB,
        gpuSummary,
        label: '显存充裕',
        advice: '可全量 GPU 卸载运行',
      };
    }
    if (estimate.totalMB <= availVramMB * 1.02) {
      return {
        level: 'tight',
        availVramMB,
        totalVramMB,
        freeRamMB,
        gpuSummary,
        label: '显存偏紧',
        advice: '建议开启 Flash Attention 或 KV 量化',
      };
    }
    if (estimate.totalMB <= availVramMB + freeRamMB * 0.85) {
      return {
        level: 'offload',
        availVramMB,
        totalVramMB,
        freeRamMB,
        gpuSummary,
        label: '需部分回退内存',
        advice: '超出当前可用显存，建议使用智能推荐分配 GPU 层数',
      };
    }
    return {
      level: 'oom',
      availVramMB,
      totalVramMB,
      freeRamMB,
      gpuSummary,
      label: '显存/内存不足',
      advice: '极易启动失败，请降低上下文或换用更小量化版本',
    };
  }

  if (estimate.totalMB <= freeRamMB * 0.8) {
    return {
      level: 'optimal',
      availVramMB: 0,
      totalVramMB: 0,
      freeRamMB,
      gpuSummary,
      label: '内存充裕',
      advice: '纯 CPU 模式内存充足',
    };
  }
  if (estimate.totalMB <= freeRamMB * 0.96) {
    return {
      level: 'tight',
      availVramMB: 0,
      totalVramMB: 0,
      freeRamMB,
      gpuSummary,
      label: '内存偏紧',
      advice: '建议适当降低上下文长度',
    };
  }
  return {
    level: 'oom',
    availVramMB: 0,
    totalVramMB: 0,
    freeRamMB,
    gpuSummary,
    label: '内存不足',
    advice: '模型体积超出当前可用系统内存',
  };
}

export function computeAutoTuneRecommendation(
  model: Model,
  preset: Preset,
  hardware: HardwareSnapshot | null,
): AutoTuneResult {
  const gpus = hardware?.gpus || [];
  const totalVramMB = gpus.reduce((sum, gpu) => sum + Math.max(0, gpu.memTotalMB || 0), 0);
  const availVramMB = gpus.reduce((sum, gpu) => sum + Math.max(0, (gpu.memTotalMB || 0) - (gpu.memUsedMB || 0)), 0);
  const hasGpu = totalVramMB > 0;
  const maxModelCtx = model.contextLength && model.contextLength >= 2048 ? model.contextLength : 131072;
  const ctxCandidates = [262144, 131072, 65536, 32768, 16384, 8192, 4096].filter((c) => c <= maxModelCtx);
  if (ctxCandidates.length === 0) ctxCandidates.push(4096);

  const reasons: string[] = [];
  let chosenCtx = ctxCandidates[ctxCandidates.length - 1];
  let chosenKvType: 'f16' | 'q8_0' | 'q4_0' = 'f16';
  let chosenGpuLayers = hasGpu ? -1 : 0;
  let enableFlashAttn = hasGpu;

  if (hasGpu) {
    const safeVramMB = availVramMB * 0.9;
    // Try full GPU offload with best context and minimal KV quantization
    let foundFull = false;
    for (const kvType of ['f16', 'q8_0', 'q4_0'] as const) {
      for (const ctx of ctxCandidates) {
        const est = computeMemoryEstimate(model, preset, { contextSize: ctx, kType: kvType, vType: kvType });
        if (est.totalMB <= safeVramMB) {
          chosenCtx = ctx;
          chosenKvType = kvType;
          chosenGpuLayers = -1;
          foundFull = true;
          break;
        }
      }
      if (foundFull) break;
    }

    if (!foundFull) {
      // Partial GPU offload: pick q8_0 KV cache and 8K (or 4K) context, compute layer split
      chosenKvType = 'q8_0';
      chosenCtx = ctxCandidates.includes(8192) ? 8192 : ctxCandidates[ctxCandidates.length - 1];
      const est = computeMemoryEstimate(model, preset, { contextSize: chosenCtx, kType: chosenKvType, vType: chosenKvType });
      const blocks = model.blockCount || 32;
      const vramForWeights = Math.max(0, safeVramMB - est.overheadMB - est.kvMB);
      const ratio = est.weightMB > 0 ? Math.min(1, vramForWeights / est.weightMB) : 0;
      chosenGpuLayers = Math.max(0, Math.min(blocks, Math.floor(blocks * ratio)));
      reasons.push(`部分卸载 ${chosenGpuLayers}/${blocks} 层至 GPU`);
    } else {
      reasons.push('全量 GPU 卸载 (-1)');
    }
  } else {
    const freeRamMB = Math.max(0, hardware?.memory?.freeMB || 8192);
    const safeRamMB = freeRamMB * 0.78;
    chosenGpuLayers = 0;
    enableFlashAttn = false;
    for (const ctx of ctxCandidates) {
      const est = computeMemoryEstimate(model, preset, { contextSize: ctx, kType: 'q8_0', vType: 'q8_0' });
      if (est.totalMB <= safeRamMB) {
        chosenCtx = ctx;
        chosenKvType = 'q8_0';
        break;
      }
    }
    reasons.push('纯 CPU 模式 (0)');
  }

  reasons.push(`上下文 ${chosenCtx >= 1024 ? `${Math.round(chosenCtx / 1024)}K` : chosenCtx}`);
  if (enableFlashAttn) reasons.push('Flash Attention');
  if (chosenKvType !== 'f16') reasons.push(`KV ${chosenKvType}`);

  const nextOfficialArgs: Preset['officialArgs'] = {
    ...preset.officialArgs,
    '--ctx-size': { enabled: true, value: String(chosenCtx) },
    '--gpu-layers': { enabled: true, value: String(chosenGpuLayers) },
  };
  if (enableFlashAttn) {
    nextOfficialArgs['--flash-attn'] = { enabled: true, value: 'on', takesValue: false };
  }
  if (chosenKvType !== 'f16') {
    nextOfficialArgs['--cache-type-k'] = { enabled: true, value: chosenKvType, takesValue: true };
    nextOfficialArgs['--cache-type-v'] = { enabled: true, value: chosenKvType, takesValue: true };
  } else {
    if (nextOfficialArgs['--cache-type-k']) {
      nextOfficialArgs['--cache-type-k'] = { ...nextOfficialArgs['--cache-type-k'], enabled: false };
    }
    if (nextOfficialArgs['--cache-type-v']) {
      nextOfficialArgs['--cache-type-v'] = { ...nextOfficialArgs['--cache-type-v'], enabled: false };
    }
  }

  return {
    preset: {
      ...preset,
      contextSize: chosenCtx,
      gpuLayers: chosenGpuLayers,
      officialArgs: nextOfficialArgs,
    },
    summary: `已应用智能推荐：${reasons.join(' · ')}`,
    reasons,
  };
}

export type LayerPlan = {
  totalLayers: number;
  gpuLayers: number;
  cpuLayers: number;
  vramWeightMB: number;
  ramSpillMB: number;
  mode: 'full-gpu' | 'hybrid' | 'cpu-only';
};

export function computeLayerPlan(
  model: Model | undefined,
  estimate: MemoryEstimate,
  hardware: HardwareSnapshot | null,
  currentGpuLayers: number,
  gpuLayersEnabled = true,
): LayerPlan | null {
  if (!model || estimate.weightMB <= 0) return null;
  const totalLayers =
    model.blockCount && model.blockCount > 0
      ? model.blockCount
      : model.parameterCount && model.parameterCount >= 60
        ? 80
        : model.parameterCount && model.parameterCount >= 25
          ? 64
          : model.parameterCount && model.parameterCount >= 12
            ? 40
            : 32;

  const hasGpu = Boolean(hardware?.gpus?.some((g) => (g.memTotalMB || 0) > 0));
  if (!hasGpu || !gpuLayersEnabled || currentGpuLayers === 0) {
    return {
      totalLayers,
      gpuLayers: 0,
      cpuLayers: totalLayers,
      vramWeightMB: 0,
      ramSpillMB: estimate.weightMB,
      mode: 'cpu-only',
    };
  }

  const gpuLayers = currentGpuLayers < 0 ? totalLayers : Math.min(totalLayers, Math.max(0, Math.round(currentGpuLayers)));
  const cpuLayers = Math.max(0, totalLayers - gpuLayers);
  const ratio = totalLayers > 0 ? gpuLayers / totalLayers : 1;
  const vramWeightMB = Math.round(estimate.weightMB * ratio);
  const ramSpillMB = Math.max(0, estimate.weightMB - vramWeightMB);
  return {
    totalLayers,
    gpuLayers,
    cpuLayers,
    vramWeightMB,
    ramSpillMB,
    mode: cpuLayers === 0 ? 'full-gpu' : gpuLayers === 0 ? 'cpu-only' : 'hybrid',
  };
}

export type QuickFitBadge = { level: 'optimal' | 'offload' | 'oom'; label: string } | null;

export function evaluateModelQuickFit(model: Model, hardware: HardwareSnapshot | null | undefined): QuickFitBadge {
  if (!hardware || (model.kind && model.kind !== 'model') || !model.size) return null;
  const weightMB = Math.ceil(model.size / 1048576);
  const neededMB = weightMB + 900; // weight + modest 4K-8K KV + runtime overhead
  const totalVramMB = (hardware.gpus || []).reduce((sum, g) => sum + Math.max(0, g.memTotalMB || 0), 0);
  const totalRamMB = Math.max(0, hardware.memory?.totalMB || 0);
  if (totalVramMB > 0) {
    if (neededMB <= totalVramMB * 0.92) return { level: 'optimal', label: '全 GPU' };
    if (neededMB <= totalVramMB + totalRamMB * 0.65) return { level: 'offload', label: '混合卸载' };
    return { level: 'oom', label: '显存偏紧' };
  }
  if (totalRamMB > 0) {
    return neededMB <= totalRamMB * 0.72 ? { level: 'offload', label: 'CPU 可运行' } : { level: 'oom', label: '内存偏紧' };
  }
  return null;
}

export type ConcurrencyAdvice = {
  maxRecommended: 1 | 2 | 4;
  configuredParallel: number;
  kvPerSlotMB: number;
  reason: string;
  warning: string;
};

export function evaluateConcurrencyLimit(
  model: Model | undefined,
  preset: Pick<Preset, 'contextSize' | 'parallel' | 'officialArgs'>,
  hardware: HardwareSnapshot | null | undefined,
): ConcurrencyAdvice {
  const configuredParallel =
    preset.officialArgs?.['--parallel']?.enabled && preset.parallel > 0 ? Math.round(preset.parallel) : 1;
  const singleSlot = computeMemoryEstimate(model, { ...preset, parallel: 1, officialArgs: { ...preset.officialArgs, '--parallel': { enabled: false, value: '1' } } });
  const kvPerSlotMB = Math.max(64, singleSlot.kvMB);

  if (!hardware) {
    const maxRec: 1 | 2 | 4 = configuredParallel >= 4 ? 4 : configuredParallel >= 2 ? 2 : 1;
    return {
      maxRecommended: maxRec,
      configuredParallel,
      kvPerSlotMB,
      reason: `未检测到硬件信息，按当前 --parallel=${configuredParallel} 建议 ≤${maxRec} 并发`,
      warning: '',
    };
  }

  const totalVramMB = (hardware.gpus || []).reduce((sum, g) => sum + Math.max(0, g.memTotalMB || 0), 0);
  const freeVramMB = (hardware.gpus || []).reduce((sum, g) => sum + Math.max(0, (g.memTotalMB || 0) - (g.memUsedMB || 0)), 0);
  const freeRamMB = Math.max(0, hardware.memory?.freeMB || 0);
  const cores = hardware.cpu?.cores || 4;

  // Estimate how many extra KV slots fit in headroom beyond current loaded state
  const headroomMB = totalVramMB > 0 ? Math.max(0, freeVramMB - 600) : Math.max(0, freeRamMB - 1536);
  const memSupportedSlots = 1 + Math.floor(headroomMB / kvPerSlotMB);
  const computeCap = totalVramMB >= 16000 ? 4 : totalVramMB >= 8000 ? 2 : totalVramMB > 0 ? 1 : cores >= 16 ? 2 : 1;
  const hwCap = Math.max(1, Math.min(4, memSupportedSlots, computeCap));
  const maxRecommended: 1 | 2 | 4 = hwCap >= 4 ? 4 : hwCap >= 2 ? 2 : 1;

  const reason =
    totalVramMB > 0
      ? `本机可用显存 ${(freeVramMB / 1024).toFixed(1)} GB，单槽 KV 约 ${(kvPerSlotMB / 1024).toFixed(2)} GB，硬件建议并发 ≤ ${maxRecommended}×`
      : `纯 CPU 模式（${cores} 核 / 可用内存 ${(freeRamMB / 1024).toFixed(1)} GB），硬件建议并发 ≤ ${maxRecommended}×`;

  const warning =
    configuredParallel === 1
      ? '当前服务 --parallel=1，选择 2×/4× 并发将在服务端排队串行执行（如需真并行请在启动页开启 --parallel）。'
      : '';

  return { maxRecommended, configuredParallel, kvPerSlotMB, reason, warning };
}

export type MaxContextOption = {
  kvType: 'f16' | 'q8_0' | 'q4_0';
  label: string;
  maxCtx: number;
  ctxLabel: string;
  estTotalGB: number;
};

const CTX_TIERS = [4096, 8192, 16384, 32768, 65536, 131072, 196608, 262144, 524288, 1048576];

export function computeMaxContextOptions(
  model: Model | undefined,
  hardware: HardwareSnapshot | null | undefined,
  preset: Pick<Preset, 'parallel' | 'officialArgs'>,
): MaxContextOption[] {
  if (!model || !hardware) return [];
  const totalVramMB = (hardware.gpus || []).reduce((sum, g) => sum + Math.max(0, g.memTotalMB || 0), 0);
  const freeVramMB = (hardware.gpus || []).reduce((sum, g) => sum + Math.max(0, (g.memTotalMB || 0) - (g.memUsedMB || 0)), 0);
  const availVramMB = totalVramMB > 0 ? Math.max(freeVramMB, Math.round(totalVramMB * 0.85)) : 0;
  const budgetMB = availVramMB > 0 ? Math.max(0, availVramMB - 650) : Math.max(0, Math.round((hardware.memory?.freeMB || 0) * 0.72));
  if (budgetMB <= 0) return [];

  const modelCap = model.contextLength && model.contextLength >= 4096 ? model.contextLength : 1048576;
  const fmtCtx = (n: number) => (n >= 1048576 ? '1M' : `${Math.round(n / 1024)}K`);

  const kvModes: { kvType: 'f16' | 'q8_0' | 'q4_0'; label: string }[] = [
    { kvType: 'f16', label: 'FP16 KV' },
    { kvType: 'q8_0', label: 'Q8_0 KV' },
    { kvType: 'q4_0', label: 'Q4_0 KV' },
  ];

  const results: MaxContextOption[] = [];
  for (const mode of kvModes) {
    let bestCtx = 0;
    let bestTotalMB = 0;
    for (const tier of CTX_TIERS) {
      if (tier > modelCap) break;
      const officialArgs = {
        ...preset.officialArgs,
        '--cache-type-k': { enabled: mode.kvType !== 'f16', value: mode.kvType },
        '--cache-type-v': { enabled: mode.kvType !== 'f16', value: mode.kvType },
      };
      const est = computeMemoryEstimate(model, { contextSize: tier, parallel: preset.parallel, officialArgs });
      if (est.totalMB <= budgetMB) {
        bestCtx = tier;
        bestTotalMB = est.totalMB;
      } else {
        break;
      }
    }
    if (bestCtx > 0) {
      results.push({
        kvType: mode.kvType,
        label: mode.label,
        maxCtx: bestCtx,
        ctxLabel: fmtCtx(bestCtx),
        estTotalGB: Number((bestTotalMB / 1024).toFixed(1)),
      });
    }
  }
  return results;
}
