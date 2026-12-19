import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildServerArgs } from './argument-builder.cjs';
import { splitArguments, findConflictingArgument } from '../command-core.cjs';

const managedFlags = new Set(['--model', '--host', '--port', '--ctx-size', '--gpu-layers', '--parallel', '--temp', '--flash-attn', '--load-mode']);

describe('server argument builder', () => {
  it('removes help default text from boolean switches and rejects arbitrary switch values', () => {
    const p = { modelPath: 'model.gguf', host: '127.0.0.1', port: 8080, contextSize: 4096, gpuLayers: -1, parallel: 1, temperature: .8, loraPaths: [], officialArgs: { '--metrics': { enabled: true, value: 'disabled' } } };
    const definitions = [{ flag: '--metrics', aliases: [], takesValue: false }, ...['--model', '--ctx-size', '--gpu-layers', '--parallel', '--temp', '--host', '--port'].map(flag => ({ flag, aliases: [], takesValue: true }))];
    const fakeFs = { existsSync: () => true };
    expect(buildServerArgs(p, { fs: fakeFs, definitions })).not.toContain('disabled');
    expect(() => buildServerArgs({ ...p, officialArgs: { '--metrics': { enabled: true, value: 'nonsense' } } }, { fs: fakeFs, definitions })).toThrow(/无需参数值/);
  });
  it('builds a complete command without dropping official values', () => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'llamadeck-args-'));
    const model = path.join(directory, 'Qwen-7B.gguf');
    fs.writeFileSync(model, 'GGUF');
    try {
      const args = buildServerArgs({ modelPath: model, host: '127.0.0.1', port: 8080, contextSize: 8192, gpuLayers: 999, parallel: 1, temperature: 0.7, loraPaths: [], extraArgs: '', officialArgs: { '--load-mode': { enabled: true, value: 'auto' }, '--flash-attn': { enabled: true, value: 'on' } } }, { fs, splitArguments, findConflictingArgument, managedFlags });
      expect(args).toContain('--load-mode');
      expect(args).toContain('auto');
      expect(args).toContain('--flash-attn');
      expect(args).toContain('on');
    } finally { fs.rmSync(directory, { recursive: true, force: true }); }
  });

  it('applies common parallel and temperature values without duplicating flags', () => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'llamadeck-args-'));
    const model = path.join(directory, 'model.gguf');
    fs.writeFileSync(model, 'GGUF');
    try {
      const args = buildServerArgs({ modelPath: model, host: '127.0.0.1', port: 8080, contextSize: 4096, gpuLayers: -1, parallel: 1, temperature: 0.8, loraPaths: [], extraArgs: '', officialArgs: { '--parallel': { enabled: true, value: '3' }, '--temp': { enabled: true, value: '0.4' } } }, { fs, splitArguments, findConflictingArgument, managedFlags });
      expect(args.filter((value) => value === '--parallel')).toHaveLength(1);
      expect(args.filter((value) => value === '--temp')).toHaveLength(1);
      expect(args[args.indexOf('--parallel') + 1]).toBe('1');
      expect(args[args.indexOf('--temp') + 1]).toBe('0.8');
    } finally { fs.rmSync(directory, { recursive: true, force: true }); }
  });

  it('rejects raw arguments that duplicate structured fields', () => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'llamadeck-args-'));
    const model = path.join(directory, 'model.gguf');
    fs.writeFileSync(model, 'GGUF');
    try {
      const p = { modelPath: model, host: '127.0.0.1', port: 8080, contextSize: 4096, gpuLayers: -1, parallel: 1, temperature: 0.8, loraPaths: [], extraArgs: '--load-mode mmap', officialArgs: {} };
      expect(buildServerArgs(p, { fs })).toContain('mmap');
      expect(() => buildServerArgs({ ...p, officialArgs: { '--load-mode': { enabled: true, value: 'auto' } } }, { fs })).toThrow(/Raw parameter conflicts/);
      expect(() => buildServerArgs({ ...p, extraArgs: '-c 8192' }, { fs })).toThrow(/Raw parameter conflicts/);
    } finally { fs.rmSync(directory, { recursive: true, force: true }); }
  });

  it('parses quoted Windows paths and detects direct, equals-form, and short alias conflicts', () => {
    expect(splitArguments('--model "D:\\AI Models\\q4.gguf" --ctx-size 8192')).toEqual(['--model', 'D:\\AI Models\\q4.gguf', '--ctx-size', '8192']);
    const managed = new Set(['--model', '--ctx-size', '--gpu-layers']);
    expect(findConflictingArgument('--model other.gguf', managed)).toBe('--model');
    expect(findConflictingArgument('--ctx-size=8192', managed)).toBe('--ctx-size=8192');
    expect(findConflictingArgument('-c 8192', managed)).toBe('-c');
    expect(findConflictingArgument('-ngl=999', managed)).toBe('-ngl=999');
    expect(findConflictingArgument('--jinja', managed)).toBeUndefined();
  });

  it('supports router multi-model mode and scaled LoRA arguments', () => {
    const fakeFs = { existsSync: () => true };
    const routerArgs = buildServerArgs(
      { launchMode: 'router', modelsDir: 'D:\\Models', modelsMax: 3, modelPath: '', host: '127.0.0.1', port: 8080, contextSize: 8192, gpuLayers: -1, parallel: 1, temperature: 0.8, loraPaths: [], officialArgs: {} },
      { fs: fakeFs },
    );
    expect(routerArgs).toContain('--models-dir');
    expect(routerArgs).toContain('D:\\Models');
    expect(routerArgs).toContain('--models-max');
    expect(routerArgs).toContain('3');
    expect(routerArgs).not.toContain('-m');

    const loraArgs = buildServerArgs(
      { modelPath: 'a.gguf', host: '127.0.0.1', port: 8080, contextSize: 4096, gpuLayers: -1, parallel: 1, temperature: 0.8, loraPaths: ['l1.gguf', 'l2.gguf'], loraScales: { 'l2.gguf': 0.6 }, officialArgs: {} },
      { fs: fakeFs },
    );
    expect(loraArgs).toEqual(expect.arrayContaining(['--lora', 'l1.gguf', '--lora-scaled', 'l2.gguf', '0.6']));
  });

  it('supports DFlash and DFlash2 speculative decoding with draftMax and draftGpuLayers', () => {
    const fakeFs = { existsSync: () => true };
    const args = buildServerArgs(
      {
        modelPath: 'D:\\Models\\Qwen3-8B-Q4_K_M.gguf',
        draftModelPath: 'D:\\Models\\Qwen3-8B-DFlash2-Q8_0.gguf',
        speculativeType: 'draft-dflash2',
        draftMax: 15,
        draftGpuLayers: -1,
        host: '127.0.0.1',
        port: 8080,
        contextSize: 8192,
        gpuLayers: -1,
        parallel: 1,
        temperature: 0.7,
        loraPaths: [],
        officialArgs: {},
      },
      { fs: fakeFs },
    );
    expect(args).toEqual(
      expect.arrayContaining([
        '--model-draft', 'D:\\Models\\Qwen3-8B-DFlash2-Q8_0.gguf',
        '--spec-type', 'draft-dflash2',
        '--spec-draft-n-max', '15',
        '--gpu-layers-draft', '-1',
      ]),
    );
    expect(() =>
      buildServerArgs(
        { modelPath: 'D:\\Models\\Qwen3-8B-DFlash-Q8_0.gguf', host: '127.0.0.1', port: 8080, contextSize: 4096, gpuLayers: -1, parallel: 1, temperature: 0.7, loraPaths: [], officialArgs: {} },
        { fs: fakeFs },
      ),
    ).toThrow(/DFlash is a speculative draft model/);
  });
});
