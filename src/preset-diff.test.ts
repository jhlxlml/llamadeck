import { describe, expect, it } from 'vitest';
import { diffPresetFields } from './preset-diff';
import type { Preset } from './types';

const base: Preset = {
  id: 'p1',
  name: 'Qwen Daily',
  engineId: 'e1',
  modelPath: 'D:/models/qwen.gguf',
  loraPaths: [],
  host: '127.0.0.1',
  port: 8080,
  apiKey: '',
  contextSize: 8192,
  gpuLayers: -1,
  parallel: 1,
  temperature: 0.7,
  extraArgs: '',
  officialArgs: {
    '--ctx-size': { enabled: true, value: '8192' },
    '--cache-type-k': { enabled: true, value: 'q8_0' },
  },
};

describe('diffPresetFields', () => {
  it('ignores internal takesValue annotations added after --help loading', () => {
    const annotated: Preset = {
      ...base,
      officialArgs: {
        '--ctx-size': { enabled: true, value: '8192', takesValue: true },
        '--cache-type-k': { enabled: true, value: 'q8_0', takesValue: true },
      },
    };
    expect(diffPresetFields(base, annotated)).toEqual([]);
  });

  it('reports exact human-readable changed fields', () => {
    const modified: Preset = {
      ...base,
      contextSize: 32768,
      port: 9090,
      officialArgs: {
        ...base.officialArgs,
        '--flash-attn': { enabled: true, value: 'on', takesValue: false },
      },
    };
    expect(diffPresetFields(base, modified)).toEqual([
      '上下文长度',
      '端口',
      '官方参数 (--flash-attn)',
    ]);
  });
});
