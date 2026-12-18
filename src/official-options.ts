export type KnownOption = { flag: string; label: string; defaultValue: string; range: string; choices?: string[]; step?: string };

export const commonOfficialOptions: KnownOption[] = [
  { flag: '--flash-attn', label: 'Flash Attention', defaultValue: 'auto', range: 'auto / on / off', choices: ['auto', 'on', 'off'] },
  { flag: '--cache-type-k', label: 'K 缓存量化', defaultValue: 'q8_0', range: 'f32、f16、bf16、q8_0、q4_0 等', choices: ['f32', 'f16', 'bf16', 'q8_0', 'q5_1', 'q5_0', 'q4_1', 'q4_0', 'iq4_nl'] },
  { flag: '--cache-type-v', label: 'V 缓存量化', defaultValue: 'q8_0', range: 'f32、f16、bf16、q8_0、q4_0 等', choices: ['f32', 'f16', 'bf16', 'q8_0', 'q5_1', 'q5_0', 'q4_1', 'q4_0', 'iq4_nl'] },
  { flag: '--batch-size', label: '逻辑批大小', defaultValue: '2048', range: '整数，≥ 1' },
  { flag: '--ubatch-size', label: '物理批大小', defaultValue: '512', range: '整数，≥ 1' },
  { flag: '--threads', label: '生成线程数', defaultValue: '-1', range: '整数，≥ -1；-1 为自动' },
  { flag: '--threads-batch', label: '批处理线程数', defaultValue: '-1', range: '整数，≥ -1；-1 为自动' },
  { flag: '--parallel', label: '并发槽位', defaultValue: '1', range: '整数，≥ -1；-1 为自动（以引擎帮助为准）' },
  { flag: '--n-predict', label: '最大生成 Token', defaultValue: '-1', range: '整数，≥ -2；-1 不限制，-2 填满上下文' },
  { flag: '--temp', label: 'Temperature / 温度', defaultValue: '0.8', range: '≥ 0；常用范围 0–2', step: '0.01' },
  { flag: '--top-k', label: 'Top-K', defaultValue: '40', range: '整数，≥ 0；0 为关闭' },
  { flag: '--top-p', label: 'Top-P', defaultValue: '0.95', range: '0–1', step: '0.01' },
  { flag: '--min-p', label: 'Min-P', defaultValue: '0.05', range: '0–1', step: '0.01' },
  { flag: '--repeat-penalty', label: '重复惩罚', defaultValue: '1.1', range: '≥ 0；1 为关闭', step: '0.01' },
  { flag: '--dry-multiplier', label: 'DRY 强度', defaultValue: '0.5', range: '≥ 0；0 为关闭', step: '0.01' },
  { flag: '--load-mode', label: '模型加载模式', defaultValue: 'auto', range: '按当前版本支持项', choices: ['auto', 'none', 'mmap', 'mlock', 'mmap+mlock', 'dio'] },
  { flag: '--reasoning', label: '推理内容处理', defaultValue: 'auto', range: 'auto / on / off', choices: ['auto', 'on', 'off'] },
  { flag: '--reasoning-preserve', label: '保留推理内容', defaultValue: 'on', range: 'on / off', choices: ['on', 'off'] },
];
