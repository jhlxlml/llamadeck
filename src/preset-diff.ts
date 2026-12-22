import type { Preset } from './types';

function normalizedArgsForCompare(args: Preset['officialArgs'] | undefined) {
  const entries = Object.entries(args || {})
    .filter(([, opt]) => opt && (opt.enabled === true || opt.enabled === false))
    .map(([flag, opt]) => [flag, { enabled: Boolean(opt.enabled), value: String(opt.value ?? '') }] as const)
    .sort(([a], [b]) => a.localeCompare(b));
  return Object.fromEntries(entries);
}

function normalizedScales(scales: Record<string, number> | undefined) {
  const entries = Object.entries(scales || {})
    .filter(([, v]) => Number.isFinite(Number(v)) && Number(v) !== 1)
    .map(([k, v]) => [k, Number(v)] as const)
    .sort(([a], [b]) => a.localeCompare(b));
  return Object.fromEntries(entries);
}

export function diffPresetFields(saved: Preset | undefined, current: Preset): string[] {
  if (!saved) return ['新建配置（尚未保存）'];
  const changes: string[] = [];
  if ((saved.name || '') !== (current.name || '')) changes.push('配置名称');
  if ((saved.launchMode || 'single') !== (current.launchMode || 'single')) changes.push('运行模式');
  if ((saved.engineId || '') !== (current.engineId || '')) changes.push('引擎');
  if ((saved.launchMode || 'single') === 'router' || (current.launchMode || 'single') === 'router') {
    if ((saved.modelsDir || '') !== (current.modelsDir || '')) changes.push('路由模型目录');
    if ((saved.modelsMax ?? 2) !== (current.modelsMax ?? 2)) changes.push('常驻上限');
  } else {
    if ((saved.modelPath || '') !== (current.modelPath || '')) changes.push('主模型');
  }
  if (Number(saved.contextSize) !== Number(current.contextSize)) changes.push('上下文长度');
  if (Number(saved.gpuLayers) !== Number(current.gpuLayers)) changes.push('GPU 层数');
  if ((saved.host || '127.0.0.1') !== (current.host || '127.0.0.1')) changes.push('监听地址');
  if (Number(saved.port) !== Number(current.port)) changes.push('端口');
  if ((saved.apiKey || '') !== (current.apiKey || '')) changes.push('API Key');
  if ((saved.mmprojPath || '') !== (current.mmprojPath || '')) changes.push('视觉投影 (mmproj)');
  if ((saved.draftModelPath || '') !== (current.draftModelPath || '')) changes.push('Draft 模型');
  if ((saved.speculativeType || 'none') !== (current.speculativeType || 'none')) changes.push('Draft 类型');
  if ((saved.draftMax || undefined) !== (current.draftMax || undefined)) changes.push('Draft 块上限');
  if ((saved.draftGpuLayers ?? undefined) !== (current.draftGpuLayers ?? undefined)) changes.push('Draft GPU 层数');
  if (
    JSON.stringify(saved.loraPaths || []) !== JSON.stringify(current.loraPaths || []) ||
    JSON.stringify(normalizedScales(saved.loraScales)) !== JSON.stringify(normalizedScales(current.loraScales))
  ) {
    changes.push('LoRA 适配器');
  }
  if ((saved.extraArgs || '').trim() !== (current.extraArgs || '').trim()) changes.push('附加参数');

  const savedArgs = normalizedArgsForCompare(saved.officialArgs);
  const currentArgs = normalizedArgsForCompare(current.officialArgs);
  const allFlags = new Set([...Object.keys(savedArgs), ...Object.keys(currentArgs)]);
  const changedFlags: string[] = [];
  for (const flag of allFlags) {
    const a = savedArgs[flag];
    const b = currentArgs[flag];
    const aEnabled = a?.enabled === true;
    const bEnabled = b?.enabled === true;
    if (aEnabled !== bEnabled) {
      changedFlags.push(flag);
    } else if (aEnabled && bEnabled && a.value !== b.value) {
      changedFlags.push(flag);
    }
  }
  if (changedFlags.length > 0) {
    const preview = changedFlags.slice(0, 3).join(', ');
    changes.push(`官方参数 (${preview}${changedFlags.length > 3 ? '…' : ''})`);
  }

  return changes;
}
