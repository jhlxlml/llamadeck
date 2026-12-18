import type { Preset } from './types';

export type OptionGroupId = 'hardware' | 'context' | 'sampling' | 'reasoning';

export type KnownOption = {
  flag: string;
  label: string;
  defaultValue: string;
  range: string;
  group: OptionGroupId;
  choices?: string[];
  step?: string;
};

export const parameterGroups: { id: OptionGroupId; label: string }[] = [
  { id: 'hardware', label: '硬件与加速' },
  { id: 'context', label: '上下文与 KV 缓存' },
  { id: 'sampling', label: '采样策略' },
  { id: 'reasoning', label: '推理与输出' },
];

export const commonOfficialOptions: KnownOption[] = [
  { flag: '--flash-attn', label: 'Flash Attention', defaultValue: 'auto', range: 'auto / on / off', group: 'hardware', choices: ['auto', 'on', 'off'] },
  { flag: '--load-mode', label: '模型加载模式', defaultValue: 'auto', range: '按当前版本支持项', group: 'hardware', choices: ['auto', 'none', 'mmap', 'mlock', 'mmap+mlock', 'dio'] },
  { flag: '--threads', label: '生成线程数', defaultValue: '-1', range: '整数，≥ -1；-1 为自动', group: 'hardware' },
  { flag: '--threads-batch', label: '批处理线程数', defaultValue: '-1', range: '整数，≥ -1；-1 为自动', group: 'hardware' },

  { flag: '--cache-type-k', label: 'K 缓存量化', defaultValue: 'q8_0', range: 'f32、f16、bf16、q8_0、q4_0 等', group: 'context', choices: ['f32', 'f16', 'bf16', 'q8_0', 'q5_1', 'q5_0', 'q4_1', 'q4_0', 'iq4_nl'] },
  { flag: '--cache-type-v', label: 'V 缓存量化', defaultValue: 'q8_0', range: 'f32、f16、bf16、q8_0、q4_0 等', group: 'context', choices: ['f32', 'f16', 'bf16', 'q8_0', 'q5_1', 'q5_0', 'q4_1', 'q4_0', 'iq4_nl'] },
  { flag: '--batch-size', label: '逻辑批大小', defaultValue: '2048', range: '整数，≥ 1', group: 'context' },
  { flag: '--ubatch-size', label: '物理批大小', defaultValue: '512', range: '整数，≥ 1', group: 'context' },
  { flag: '--parallel', label: '并发槽位', defaultValue: '1', range: '整数，≥ -1；-1 为自动（以引擎帮助为准）', group: 'context' },

  { flag: '--temp', label: 'Temperature / 温度', defaultValue: '0.8', range: '≥ 0；常用范围 0–2', group: 'sampling', step: '0.01' },
  { flag: '--top-k', label: 'Top-K', defaultValue: '40', range: '整数，≥ 0；0 为关闭', group: 'sampling' },
  { flag: '--top-p', label: 'Top-P', defaultValue: '0.95', range: '0–1', group: 'sampling', step: '0.01' },
  { flag: '--min-p', label: 'Min-P', defaultValue: '0.05', range: '0–1', group: 'sampling', step: '0.01' },
  { flag: '--repeat-penalty', label: '重复惩罚', defaultValue: '1.1', range: '≥ 0；1 为关闭', group: 'sampling', step: '0.01' },
  { flag: '--dry-multiplier', label: 'DRY 强度', defaultValue: '0.5', range: '≥ 0；0 为关闭', group: 'sampling', step: '0.01' },

  { flag: '--n-predict', label: '最大生成 Token', defaultValue: '-1', range: '整数，≥ -2；-1 不限制，-2 填满上下文', group: 'reasoning' },
  { flag: '--reasoning', label: '推理内容处理', defaultValue: 'auto', range: 'auto / on / off', group: 'reasoning', choices: ['auto', 'on', 'off'] },
  { flag: '--reasoning-preserve', label: '保留推理内容', defaultValue: 'on', range: 'on / off', group: 'reasoning', choices: ['on', 'off'] },
];

export type ParameterTemplate = {
  id: string;
  label: string;
  description: string;
  apply: (preset: Preset) => Preset;
};

export const parameterTemplates: ParameterTemplate[] = [
  {
    id: 'coding',
    label: '极速编码',
    description: '低温低随机性 + Flash Attention，适合代码补全与精准问答',
    apply: (preset) => ({
      ...preset,
      temperature: 0.2,
      officialArgs: {
        ...preset.officialArgs,
        '--flash-attn': { enabled: true, value: 'on' },
        '--temp': { enabled: true, value: '0.2' },
        '--top-p': { enabled: true, value: '0.9' },
        '--min-p': { enabled: true, value: '0.05' },
      },
    }),
  },
  {
    id: 'long-ctx',
    label: '长上下文省显存',
    description: '32K 上下文 + Q8_0 KV 缓存量化 + Flash Attention',
    apply: (preset) => ({
      ...preset,
      contextSize: 32768,
      officialArgs: {
        ...preset.officialArgs,
        '--ctx-size': { enabled: true, value: '32768' },
        '--flash-attn': { enabled: true, value: 'on' },
        '--cache-type-k': { enabled: true, value: 'q8_0' },
        '--cache-type-v': { enabled: true, value: 'q8_0' },
      },
    }),
  },
  {
    id: 'creative',
    label: '创意写作',
    description: '较高温度 + Min-P + DRY 抑制重复，适合长文与角色扮演',
    apply: (preset) => ({
      ...preset,
      temperature: 0.85,
      officialArgs: {
        ...preset.officialArgs,
        '--temp': { enabled: true, value: '0.85' },
        '--min-p': { enabled: true, value: '0.05' },
        '--dry-multiplier': { enabled: true, value: '0.5' },
      },
    }),
  },
  {
    id: 'cpu-safe',
    label: '低配 CPU 兜底',
    description: '关闭 GPU 卸载、4K 上下文、单并发，最大化兼容性',
    apply: (preset) => ({
      ...preset,
      contextSize: 4096,
      gpuLayers: 0,
      parallel: 1,
      officialArgs: {
        ...preset.officialArgs,
        '--ctx-size': { enabled: true, value: '4096' },
        '--gpu-layers': { enabled: true, value: '0' },
        '--parallel': { enabled: true, value: '1' },
      },
    }),
  },
];
