import { describe, expect, it } from 'vitest';
import { computeAutoTuneRecommendation, computeLayerPlan, computeMemoryEstimate, evaluateConcurrencyLimit, evaluateHardwareFit, evaluateModelQuickFit } from './auto-tune';
import type { HardwareSnapshot, Model, Preset } from './types';

const baseModel: Model = {
  path: 'D:/models/qwen-7b-q4_k_m.gguf',
  name: 'qwen-7b-q4_k_m.gguf',
  size: 4.5 * 1024 * 1024 * 1024, // 4.5 GB
  blockCount: 32,
  kvHeads: 4,
  headDim: 128,
  contextLength: 32768,
  favorite: false,
};

const basePreset: Preset = {
  id: 'p1',
  name: 'Test',
  engineId: 'e1',
  modelPath: baseModel.path,
  loraPaths: [],
  host: '127.0.0.1',
  port: 8080,
  apiKey: '',
  contextSize: 8192,
  gpuLayers: -1,
  parallel: 1,
  temperature: 0.7,
  extraArgs: '',
  officialArgs: {},
};

const makeHardware = (gpuTotalMB: number, gpuUsedMB: number, freeRamMB = 16384): HardwareSnapshot => ({
  timestamp: Date.now(),
  cpu: { model: 'Test CPU', cores: 16, speedMHz: 4200, usagePercent: 10, tempC: 50, tempSource: 'test' },
  memory: { totalMB: 32768, usedMB: 32768 - freeRamMB, freeMB: freeRamMB, usedPercent: 50, processMB: 200 },
  gpus: gpuTotalMB > 0
    ? [{
        index: 0,
        name: 'RTX 4070',
        vendor: 'NVIDIA',
        tempC: 45,
        utilPercent: 5,
        memUtilPercent: 10,
        memUsedMB: gpuUsedMB,
        memTotalMB: gpuTotalMB,
        powerW: 20,
        powerLimitW: 200,
        fanPercent: 30,
        clockMHz: 1800,
        driverVersion: '560.0',
      }]
    : [],
  disks: [],
  system: { hostname: 'test', platform: 'win32', arch: 'x64', uptimeSec: 3600, dataRoot: 'D:/data' },
});

describe('auto-tune & VRAM fit', () => {
  it('detects optimal VRAM fit on a 12GB GPU and recommends full offload + high context', () => {
    const hw = makeHardware(12288, 1024); // 11.2 GB free VRAM
    const est = computeMemoryEstimate(baseModel, basePreset);
    expect(est.exactKv).toBe(true);
    const fit = evaluateHardwareFit(est, hw);
    expect(fit.level).toBe('optimal');

    const rec = computeAutoTuneRecommendation(baseModel, basePreset, hw);
    expect(rec.preset.gpuLayers).toBe(-1);
    expect(rec.preset.contextSize).toBe(32768);
    expect(rec.preset.officialArgs['--flash-attn']?.enabled).toBe(true);
  });

  it('recommends partial GPU offload when model exceeds available VRAM', () => {
    const hw = makeHardware(4096, 512); // 3.5 GB free VRAM vs 4.5 GB model
    const est = computeMemoryEstimate(baseModel, basePreset);
    const fit = evaluateHardwareFit(est, hw);
    expect(fit.level).toBe('offload');

    const rec = computeAutoTuneRecommendation(baseModel, basePreset, hw);
    expect(rec.preset.gpuLayers).toBeGreaterThan(0);
    expect(rec.preset.gpuLayers).toBeLessThan(32);
    expect(rec.preset.officialArgs['--cache-type-k']?.value).toBe('q8_0');
  });

  it('flags OOM when neither VRAM nor system RAM can fit the model', () => {
    const hw = makeHardware(2048, 1024, 1024);
    const est = computeMemoryEstimate(baseModel, basePreset);
    const fit = evaluateHardwareFit(est, hw);
    expect(fit.level).toBe('oom');
  });

  it('computes GPU/RAM layer allocation plan and quick model fit badge', () => {
    const hw12 = makeHardware(12288, 1024);
    const est = computeMemoryEstimate(baseModel, basePreset);
    const full = computeLayerPlan(baseModel, est, hw12, -1);
    expect(full?.mode).toBe('full-gpu');
    expect(full?.gpuLayers).toBe(32);
    expect(full?.ramSpillMB).toBe(0);

    const hybrid = computeLayerPlan(baseModel, est, hw12, 20);
    expect(hybrid?.mode).toBe('hybrid');
    expect(hybrid?.gpuLayers).toBe(20);
    expect(hybrid?.cpuLayers).toBe(12);
    expect(hybrid?.ramSpillMB).toBeGreaterThan(0);

    expect(evaluateModelQuickFit(baseModel, hw12)?.level).toBe('optimal');
    expect(evaluateModelQuickFit(baseModel, makeHardware(4096, 512))?.level).toBe('offload');
  });

  it('caps recommended benchmark concurrency based on GPU VRAM and CPU hardware', () => {
    const hw24 = makeHardware(24576, 6000);
    const hw6 = makeHardware(6144, 5200);
    const parallelPreset: Preset = { ...basePreset, parallel: 4, officialArgs: { '--parallel': { enabled: true, value: '4' } } };

    expect(evaluateConcurrencyLimit(baseModel, parallelPreset, hw24).maxRecommended).toBe(4);
    expect(evaluateConcurrencyLimit(baseModel, parallelPreset, hw6).maxRecommended).toBe(1);
    expect(evaluateConcurrencyLimit(baseModel, basePreset, hw24).warning).toContain('--parallel=1');
  });
});
