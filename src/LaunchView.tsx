import { useEffect, useState } from 'react';
import type { Asset, Engine, HardwareSnapshot, Model, Preset, PreflightCheck, ServerState } from './types';
import CommandSummary from './CommandSummary';
import OfficialParameters from './OfficialParameters';
import ModelPicker from './ModelPicker';
import UiIcon from './UiIcon';
import { useI18n } from './i18n-context';
import { computeAutoTuneRecommendation, computeMemoryEstimate, evaluateHardwareFit } from './auto-tune';
import { findMatchingDflash, findMatchingMmproj } from './asset-matcher';
import { applyCommand, inferSpeculativeType } from './command-model';

const modelFamilyTemplates: {
  id: string;
  label: string;
  apply: (p: Preset) => Preset;
}[] = [
  {
    id: 'qwen3-think',
    label: 'Qwen3 思考模式',
    apply: (p) => ({
      ...p,
      temperature: 0.6,
      officialArgs: {
        ...p.officialArgs,
        '--temp': { enabled: true, value: '0.6' },
        '--top-p': { enabled: true, value: '0.95', takesValue: true },
        '--top-k': { enabled: true, value: '20', takesValue: true },
        '--min-p': { enabled: true, value: '0', takesValue: true },
        '--flash-attn': { enabled: true, value: 'on', takesValue: false },
      },
    }),
  },
  {
    id: 'qwen3-fast',
    label: 'Qwen3 非思考 / 日常',
    apply: (p) => ({
      ...p,
      temperature: 0.7,
      officialArgs: {
        ...p.officialArgs,
        '--temp': { enabled: true, value: '0.7' },
        '--top-p': { enabled: true, value: '0.8', takesValue: true },
        '--top-k': { enabled: true, value: '20', takesValue: true },
        '--min-p': { enabled: true, value: '0', takesValue: true },
        '--flash-attn': { enabled: true, value: 'on', takesValue: false },
      },
    }),
  },
  {
    id: 'deepseek-r1',
    label: 'DeepSeek-R1 推理',
    apply: (p) => ({
      ...p,
      temperature: 0.6,
      officialArgs: {
        ...p.officialArgs,
        '--temp': { enabled: true, value: '0.6' },
        '--top-p': { enabled: true, value: '0.95', takesValue: true },
        '--flash-attn': { enabled: true, value: 'on', takesValue: false },
      },
    }),
  },
  {
    id: 'gemma3',
    label: 'Gemma-3 推荐',
    apply: (p) => ({
      ...p,
      temperature: 1.0,
      officialArgs: {
        ...p.officialArgs,
        '--temp': { enabled: true, value: '1.0' },
        '--top-p': { enabled: true, value: '0.95', takesValue: true },
        '--top-k': { enabled: true, value: '64', takesValue: true },
        '--min-p': { enabled: true, value: '0.01', takesValue: true },
        '--flash-attn': { enabled: true, value: 'on', takesValue: false },
      },
    }),
  },
  {
    id: 'coding',
    label: '编程 / 低温度精准',
    apply: (p) => ({
      ...p,
      temperature: 0.2,
      officialArgs: {
        ...p.officialArgs,
        '--temp': { enabled: true, value: '0.2' },
        '--top-p': { enabled: true, value: '0.9', takesValue: true },
        '--min-p': { enabled: true, value: '0.05', takesValue: true },
        '--repeat-penalty': { enabled: true, value: '1.05', takesValue: true },
        '--flash-attn': { enabled: true, value: 'on', takesValue: false },
      },
    }),
  },
  {
    id: 'dflash-turbo',
    label: 'DFlash 极速模式',
    apply: (p) => ({
      ...p,
      draftMax: 15,
      draftGpuLayers: -1,
      officialArgs: {
        ...p.officialArgs,
        '--flash-attn': { enabled: true, value: 'on', takesValue: false },
        '--cache-type-k': { enabled: true, value: 'q8_0', takesValue: true },
        '--cache-type-v': { enabled: true, value: 'q8_0', takesValue: true },
      },
    }),
  },
];

function NumericInput({
  value,
  disabled,
  ariaLabel,
  onCommit,
}: {
  value: number;
  disabled?: boolean;
  ariaLabel?: string;
  onCommit: (next: number, raw: string) => void;
}) {
  const [draft, setDraft] = useState(() => (Number.isFinite(value) ? String(value) : ''));
  useEffect(() => {
    if (Number.isFinite(value) && Number(draft) !== value) {
      setDraft(String(value));
    }
  }, [value]);
  return (
    <input
      aria-label={ariaLabel}
      type="number"
      disabled={disabled}
      value={draft}
      onChange={(event) => {
        const raw = event.target.value;
        setDraft(raw);
        if (raw.trim() === '' || raw === '-') return;
        const parsed = Number(raw);
        if (Number.isFinite(parsed)) onCommit(parsed, raw);
      }}
      onBlur={() => {
        if (draft.trim() === '' || draft === '-' || !Number.isFinite(Number(draft))) {
          setDraft(Number.isFinite(value) ? String(value) : '');
        }
      }}
    />
  );
}

export function PreflightSummary({ checks, loading }: { checks: PreflightCheck[]; loading?: boolean }) {
  const { t } = useI18n();
  const problems = checks.filter((check) => !check.ok);
  if (!loading && problems.length === 0) {
    return (
      <div className="s-preflight ok">
        <div className="s-preflight-summary">
          <UiIcon name="check" size={14} />
          <span>{t.launch.preflightOk}</span>
        </div>
      </div>
    );
  }
  return (
    <div className={`s-preflight ${problems.length ? 'has-problems' : 'ok'}`}>
      <details>
        <summary className="s-preflight-summary">
          <UiIcon name={loading ? 'refresh' : 'alert'} size={14} />
          <span>{loading ? t.common.checking : `${problems.length} 项待处理`}</span>
          {problems.length > 0 && <UiIcon name="chevron" size={13} />}
        </summary>
        {problems.length > 0 && (
          <div className="s-preflight-details">
            {problems.map((check) => (
              <div key={check.name} className="s-preflight-item">
                <b>{check.name}</b>
                <span>{check.detail}</span>
                {check.advice && <small>{check.advice}</small>}
              </div>
            ))}
          </div>
        )}
      </details>
    </div>
  );
}

export default function LaunchView({ preset, presets, dirty, engines, directories, primaryModels, draftModels, assets, state, onChange, onSelectPreset, onNew, onDuplicate, onDelete, onSave, onSaveAndRestart, onClearEngine, onImport, onExport, onCreateFromCommand, onAddEngine, onAddModels }: { preset: Preset; presets: Preset[]; dirty: boolean; engines: Engine[]; directories: string[]; primaryModels: Model[]; draftModels: Model[]; assets: Asset[]; state: ServerState; onChange: (preset: Preset) => void; onSelectPreset: (preset: Preset) => void; onNew: () => void; onDuplicate: () => void; onDelete: (preset: Preset) => void; onSave: () => void; onSaveAndRestart?: () => void; onClearEngine: () => void; onImport: () => void; onExport: () => void; onCreateFromCommand?: (next: Preset) => void; onAddEngine?: () => void; onAddModels?: () => void }) {
  const { t } = useI18n();
  const [lowerTab, setLowerTab] = useState<'params' | 'command' | 'both'>('both');
  const [copiedEndpoint, setCopiedEndpoint] = useState(false);
  const [cmdModalOpen, setCmdModalOpen] = useState(false);
  const [cmdText, setCmdText] = useState('');
  const [cmdName, setCmdName] = useState('');
  const [cmdError, setCmdError] = useState('');
  const [editingPresetId, setEditingPresetId] = useState('');
  const field = (label: string, child: React.ReactNode, flag?: string) => (
    <label className="s-field">
      <span className="s-field-label">
        <span>{label}</span>
        {flag && <code className="s-field-flag">{flag}</code>}
      </span>
      {child}
    </label>
  );
  const selectedEngine = engines.find((engine) => engine.id === preset.engineId);
  const [showApiKey, setShowApiKey] = useState(false);
  const [devices, setDevices] = useState<{ id: string; label: string }[]>([]);
  const [devicesLoading, setDevicesLoading] = useState(false);
  const [devicesError, setDevicesError] = useState('');
  const [hardware, setHardware] = useState<HardwareSnapshot | null>(null);
  const [tuneNote, setTuneNote] = useState('');

  useEffect(() => {
    let active = true;
    if (typeof window.llama?.systemMonitor === 'function') {
      window.llama
        .systemMonitor()
        .then((snap) => {
          if (active) setHardware(snap);
        })
        .catch(() => {});
    }
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    setTuneNote('');
    setEditingPresetId('');
  }, [preset.id, preset.modelPath]);

  useEffect(() => {
    setDevices([]);
    setDevicesError('');
  }, [preset.engineId]);

  const detectDevices = async () => {
    if (!selectedEngine || typeof window.llama?.engineDevices !== 'function') return;
    setDevicesLoading(true);
    setDevicesError('');
    try {
      const found = await window.llama.engineDevices(selectedEngine);
      setDevices(found);
      if (!found.length) setDevicesError('当前引擎未报告可用计算设备（可能为纯 CPU 构建或旧版本）。');
    } catch (error) {
      setDevicesError(String(error));
    } finally {
      setDevicesLoading(false);
    }
  };

  const selectedDevices = (preset.officialArgs['--device']?.enabled ? preset.officialArgs['--device'].value : '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);

  const toggleDevice = (deviceId: string) => {
    const nextList = selectedDevices.includes(deviceId)
      ? selectedDevices.filter((item) => item !== deviceId)
      : [...selectedDevices, deviceId];
    onChange({
      ...preset,
      officialArgs: {
        ...preset.officialArgs,
        '--device': { enabled: nextList.length > 0, value: nextList.join(','), takesValue: true },
      },
    });
  };

  const selectedModel = primaryModels.find((model) => model.path === preset.modelPath);
  const suggestedMmproj = !preset.mmprojPath ? findMatchingMmproj(selectedModel, assets, primaryModels) : undefined;
  const suggestedDflash = !preset.draftModelPath ? findMatchingDflash(selectedModel, draftModels, primaryModels) : undefined;
  const memEst = computeMemoryEstimate(selectedModel, preset);
  const { weightMB, kvMB, totalMB: totalEstMB, exactKv } = memEst;
  const hwFit = evaluateHardwareFit(memEst, hardware);
  const applyAutoTune = () => {
    if (!selectedModel) return;
    const result = computeAutoTuneRecommendation(selectedModel, preset, hardware);
    onChange(result.preset);
    setTuneNote(result.summary);
  };
  const needsSetup = engines.length === 0 || directories.length === 0;
  const endpointHost = preset.host === '0.0.0.0' ? '127.0.0.1' : (preset.host || '127.0.0.1');
  const endpointBase = `http://${endpointHost}:${preset.port || 8080}`;
  const gpuLayersEnabled = preset.officialArgs['--gpu-layers']?.enabled !== false;
  const copyEndpoint = async () => {
    try {
      await navigator.clipboard.writeText(`${endpointBase}/v1`);
      setCopiedEndpoint(true);
      window.setTimeout(() => setCopiedEndpoint(false), 1400);
    } catch {
      // ignore clipboard errors
    }
  };
  const createPresetFromCommand = () => {
    const raw = cmdText.trim();
    if (!raw) {
      setCmdError('请粘贴完整的 llama-server 命令。');
      return;
    }
    try {
      const parsed = applyCommand(raw, { ...preset, id: crypto.randomUUID(), name: cmdName.trim() || '命令导入配置' });
      const derivedName =
        cmdName.trim() ||
        parsed.modelPath?.split(/[\\/]/).pop()?.replace(/\.gguf$/i, '') ||
        (parsed.launchMode === 'router' ? '多模型路由配置' : '命令导入配置');
      const next: Preset = { ...parsed, id: crypto.randomUUID(), name: derivedName };
      if (onCreateFromCommand) onCreateFromCommand(next);
      else onChange(next);
      setCmdModalOpen(false);
      setCmdText('');
      setCmdName('');
      setCmdError('');
    } catch (err) {
      setCmdError(err instanceof Error ? err.message : String(err));
    }
  };
  return <>
    {needsSetup && (
      <div className="s-onboarding" role="region" aria-label="快速上手引导">
        <span className="s-onboarding-title"><UiIcon name="sparkles" size={15} />快速上手：</span>
        <button type="button" className={`s-step-pill ${engines.length > 0 ? 'done' : ''}`} onClick={onAddEngine}>
          {engines.length > 0 ? <UiIcon name="check" size={13} /> : <b>1</b>}
          添加 llama.cpp 引擎
        </button>
        <span className="s-step-arrow">→</span>
        <button type="button" className={`s-step-pill ${directories.length > 0 ? 'done' : ''}`} onClick={onAddModels}>
          {directories.length > 0 ? <UiIcon name="check" size={13} /> : <b>2</b>}
          添加模型目录
        </button>
        <span className="s-step-arrow">→</span>
        <span className="s-step-pill muted"><b>3</b> 选择模型并启动</span>
      </div>
    )}
    <div className="s-preset-bar">
      <div className="s-preset-actions">
        <button type="button" className="s-new-preset s-icon-btn-sm" title={t.launch.newPreset} aria-label={t.launch.newPreset} onClick={onNew}><UiIcon name="plus" size={15} /></button>
        <button type="button" className="s-new-preset s-icon-btn-sm" title={t.launch.duplicatePreset} aria-label={t.launch.duplicatePreset} onClick={onDuplicate}><UiIcon name="copy" size={14} /></button>
        <button type="button" className="s-new-preset s-icon-btn-sm" title={t.launch.fromCommand} aria-label={t.launch.fromCommand} onClick={() => { setCmdError(''); setCmdModalOpen(true); }}><UiIcon name="terminal" size={14} /></button>
      </div>
      <div className="s-preset-list" role="tablist" aria-label={t.launch.presetName}>
        {(() => {
          const hasActiveInList = presets.some((item) => item.id === preset.id);
          const displayPresets = hasActiveInList ? presets : [...presets, preset];
          return displayPresets.map((item) => {
            const isActive = item.id === preset.id;
            const isEditing = isActive && editingPresetId === item.id;
            const displayName = isActive ? (preset.name || item.name) : item.name;
            const isSaved = presets.some((p) => p.id === item.id);
            return (
              <div key={item.id} className={`s-preset ${isActive ? 'active' : ''} ${isEditing ? 'editing' : ''}`}>
                {isEditing ? (
                  <input
                    type="text"
                    className="s-preset-inline-input"
                    autoFocus
                    value={preset.name}
                    placeholder={t.launch.presetNamePlaceholder}
                    aria-label={t.launch.presetName}
                    onFocus={(event) => event.currentTarget.select()}
                    onChange={(event) => onChange({ ...preset, name: event.target.value })}
                    onBlur={() => setEditingPresetId('')}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') {
                        event.preventDefault();
                        setEditingPresetId('');
                        onSave();
                      } else if (event.key === 'Escape') {
                        event.preventDefault();
                        setEditingPresetId('');
                      }
                    }}
                  />
                ) : (
                  <button
                    type="button"
                    title={isActive ? `${displayName}（点击编辑名称）` : displayName}
                    onClick={() => {
                      if (isActive) setEditingPresetId(item.id);
                      else onSelectPreset(item);
                    }}
                    onDoubleClick={() => {
                      if (isActive) setEditingPresetId(item.id);
                    }}
                  >
                    <span className="s-preset-name">{displayName}</span>
                    {isActive && dirty && <span className="s-preset-dot" title="未保存修改" />}
                  </button>
                )}
                {isSaved && (
                  <button type="button" className="s-preset-remove" title={t.common.remove} aria-label={`${t.common.remove} ${item.name}`} onClick={() => onDelete(item)}>
                    <UiIcon name="close" size={13} />
                  </button>
                )}
              </div>
            );
          });
        })()}
      </div>
      <div className="s-preset-rename">
        {dirty && onSaveAndRestart && (state.status === 'ready' || state.status === 'starting') && state.preset?.id === preset.id && (
          <button
            type="button"
            className="primary s-preset-quick-save s-icon-btn-sm"
            title="保存并重启服务使修改生效"
            aria-label="保存并重启服务"
            onClick={onSaveAndRestart}
          >
            <UiIcon name="refresh" size={14} />
          </button>
        )}
        <button
          type="button"
          className={`s-preset-quick-save s-icon-btn-sm ${dirty ? 'primary' : ''}`}
          title={dirty ? t.launch.saveChanges : t.launch.saveCurrent}
          aria-label={dirty ? t.launch.saveChanges : t.launch.saveCurrent}
          onClick={onSave}
        >
          <UiIcon name="save" size={14} />
        </button>
      </div>
    </div>
    <div className="s-launch">
      <section className="s-card s-core">
        <div className="s-section-heading">
          <h2 className="s-section-title"><UiIcon name="sliders" />{t.launch.coreConfig}</h2>
          <div className="s-settings-buttons">
            <select
              className="s-prompt-select"
              aria-label={t.launch.templateMenu}
              title={t.launch.templateMenu}
              value=""
              onChange={(event) => {
                const tpl = modelFamilyTemplates.find((item) => item.id === event.target.value);
                if (!tpl) return;
                onChange(tpl.apply(preset));
                setTuneNote(`已套用「${tpl.label}」推荐参数`);
              }}
            >
              <option value="">{t.launch.templateMenu}</option>
              {modelFamilyTemplates.map((tpl) => (
                <option key={tpl.id} value={tpl.id}>{tpl.label}</option>
              ))}
            </select>
            <div className="s-mode-switch" role="tablist" aria-label="Launch mode">
            <button
              type="button"
              role="tab"
              aria-selected={(preset.launchMode || 'single') === 'single'}
              className={(preset.launchMode || 'single') === 'single' ? 'active' : ''}
              onClick={() => onChange({ ...preset, launchMode: 'single' })}
            >
              {t.launch.singleMode}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={preset.launchMode === 'router'}
              className={preset.launchMode === 'router' ? 'active' : ''}
              onClick={() => onChange({ ...preset, launchMode: 'router', modelsDir: preset.modelsDir || directories[0] || '' })}
            >
              {t.launch.routerMode}
            </button>
            </div>
          </div>
        </div>
        {field(
          t.launch.engine,
          <div className="s-inline">
            <select value={preset.engineId} onChange={(event) => onChange({ ...preset, engineId: event.target.value })}>
              <option value="">{t.launch.selectEngine}</option>
              {engines.map((engine) => (
                <option key={engine.id} value={engine.id}>
                  {engine.name} · {(engine.kind || 'unknown').toUpperCase()}{!engine.valid ? ' · Invalid' : ''}
                </option>
              ))}
            </select>
            {preset.engineId && (
              <button type="button" className="s-icon-btn s-engine-clear" title={t.common.clear} aria-label={t.common.clear} onClick={onClearEngine}>
                <UiIcon name="close" size={15} />
              </button>
            )}
          </div>,
        )}
        {preset.launchMode === 'router' ? (
          <div className="s-router-fields">
            {field(
              t.launch.routerDir,
              <select value={preset.modelsDir || ''} onChange={(event) => onChange({ ...preset, modelsDir: event.target.value })}>
                <option value="">{t.launch.selectRouterDir}</option>
                {directories.map((dir) => (
                  <option key={dir} value={dir}>{dir}</option>
                ))}
              </select>,
              '--models-dir',
            )}
            {field(
              t.launch.routerMax,
              <NumericInput
                ariaLabel={t.launch.routerMax}
                value={preset.modelsMax ?? 2}
                onCommit={(modelsMax) => onChange({ ...preset, modelsMax: Math.max(1, Math.round(modelsMax)) })}
              />,
              '--models-max',
            )}
          </div>
        ) : (
          <>
            <div className="s-field">
              <span className="s-field-label"><span>{t.launch.mainModel}</span></span>
              <ModelPicker models={primaryModels} value={preset.modelPath} onChange={(modelPath) => onChange({ ...preset, modelPath })} />
            </div>
            {suggestedMmproj && (
              <div className="s-asset-hint" role="status">
                <span className="s-asset-hint-text"><UiIcon name="sparkles" size={15} /><span>{t.launch.mmprojHint}<strong>{suggestedMmproj.name}</strong></span></span>
                <button type="button" onClick={() => onChange({ ...preset, mmprojPath: suggestedMmproj.path })}>
                  {t.launch.bindMmproj}
                </button>
              </div>
            )}
            {suggestedDflash && (
              <div className="s-asset-hint" role="status">
                <span className="s-asset-hint-text"><UiIcon name="zap" size={15} /><span>{t.launch.dflashHint}<strong>{suggestedDflash.name}</strong></span></span>
                <button
                  type="button"
                  onClick={() =>
                    onChange({
                      ...preset,
                      draftModelPath: suggestedDflash.path,
                      speculativeType: inferSpeculativeType(suggestedDflash.path),
                      draftMax: preset.draftMax || 15,
                      draftGpuLayers: preset.draftGpuLayers ?? -1,
                    })
                  }
                >
                  {t.launch.bindDflash}
                </button>
              </div>
            )}
          </>
        )}
        <div className="s-grid-2">
          <div className="s-field">
            <span className="s-field-label"><span>{t.launch.context}</span><code className="s-field-flag">--ctx-size</code></span>
            <NumericInput
              ariaLabel={t.launch.context}
              value={preset.contextSize}
              onCommit={(contextSize, raw) =>
                onChange({
                  ...preset,
                  contextSize,
                  officialArgs: { ...preset.officialArgs, '--ctx-size': { enabled: true, value: raw } },
                })
              }
            />
            <div className="s-quick-chips">
              {[
                [8192, '8K'],
                [16384, '16K'],
                [32768, '32K'],
                [65536, '64K'],
                [131072, '128K'],
                [262144, '256K'],
                [524288, '512K'],
                [1048576, '1M'],
              ].map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  className={`s-chip ${preset.contextSize === val ? 'active' : ''}`}
                  title={`设为 ${Number(val).toLocaleString()} tokens`}
                  onClick={() =>
                    onChange({
                      ...preset,
                      contextSize: Number(val),
                      officialArgs: { ...preset.officialArgs, '--ctx-size': { enabled: true, value: String(val) } },
                    })
                  }
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
          <div className="s-field">
            <div className="s-gpu-header">
              <span>{t.launch.gpuLayers}</span>
              <label className="s-param-switch s-gpu-switch" title={gpuLayersEnabled ? '关闭 GPU 层数参数' : '启用 GPU 层数参数'}>
                <input
                  type="checkbox"
                  aria-label="启用 GPU 层数参数"
                  checked={gpuLayersEnabled}
                  onChange={(event) =>
                    onChange({
                      ...preset,
                      officialArgs: { ...preset.officialArgs, '--gpu-layers': { enabled: event.target.checked, value: String(preset.gpuLayers) } },
                    })
                  }
                />
                <span aria-hidden="true" />
                <em>{gpuLayersEnabled ? '开' : '关'}</em>
              </label>
            </div>
            <NumericInput
              ariaLabel={t.launch.gpuLayers}
              value={preset.gpuLayers}
              disabled={!gpuLayersEnabled}
              onCommit={(gpuLayers) => {
                const current = preset.officialArgs['--gpu-layers'];
                onChange({
                  ...preset,
                  gpuLayers,
                  ...(current ? { officialArgs: { ...preset.officialArgs, '--gpu-layers': { ...current, value: String(gpuLayers) } } } : {}),
                });
              }}
            />
            {gpuLayersEnabled && (
              <div className="s-quick-chips">
                {[
                  [-1, '全卸载 (-1)'],
                  [0, '仅 CPU (0)'],
                ].map(([val, label]) => (
                  <button
                    key={val}
                    type="button"
                    className={`s-chip ${preset.gpuLayers === val ? 'active' : ''}`}
                    onClick={() => {
                      const current = preset.officialArgs['--gpu-layers'];
                      onChange({
                        ...preset,
                        gpuLayers: Number(val),
                        ...(current ? { officialArgs: { ...preset.officialArgs, '--gpu-layers': { ...current, value: String(val) } } } : {}),
                      });
                    }}
                  >
                    {label}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
        {selectedModel && (
          <div className={`s-mem-budget fit-${hwFit.level}`} title={hwFit.advice || '启发式粗估，不含框架开销与具体 GPU 架构差异'}>
            <div className="s-mem-budget-head">
              <div className="s-mem-budget-title">
                <span>{exactKv ? '架构级显存估算' : '显存粗估'}：<strong>{(totalEstMB / 1024).toFixed(1)} GB</strong></span>
                {hwFit.label && <span className={`s-fit-badge ${hwFit.level}`}>{hwFit.label}</span>}
              </div>
              <button
                type="button"
                className="s-autotune-btn"
                title="根据当前可用显存与模型架构自动推荐 GPU 层数、上下文、Flash Attention 与 KV 量化"
                onClick={applyAutoTune}
              >
                <UiIcon name="sparkles" size={13} />
                <span>{t.launch.smartTune}</span>
              </button>
            </div>
            <div className="s-mem-budget-sub">
              <small>权重 {(weightMB / 1024).toFixed(1)} GB + KV 约 {(kvMB / 1024).toFixed(2)} GB</small>
              {hwFit.totalVramMB > 0 ? (
                <small>可用显存 {(hwFit.availVramMB / 1024).toFixed(1)} / {(hwFit.totalVramMB / 1024).toFixed(1)} GB ({hwFit.gpuSummary})</small>
              ) : hwFit.freeRamMB > 0 ? (
                <small>可用内存 {(hwFit.freeRamMB / 1024).toFixed(1)} GB</small>
              ) : null}
            </div>
            <div className="s-progress-track">
              <div
                className={`s-progress-fill ${hwFit.level === 'oom' ? 'danger' : ''}`}
                style={{
                  width: `${Math.min(
                    100,
                    Math.round((weightMB / Math.max(1, hwFit.availVramMB > 0 ? Math.max(hwFit.availVramMB, totalEstMB) : totalEstMB)) * 100),
                  )}%`,
                }}
              />
              <div
                className="s-progress-fill secondary"
                style={{
                  width: `${Math.min(
                    100,
                    Math.round((kvMB / Math.max(1, hwFit.availVramMB > 0 ? Math.max(hwFit.availVramMB, totalEstMB) : totalEstMB)) * 100),
                  )}%`,
                }}
              />
            </div>
            {tuneNote && <div className="s-tune-note"><UiIcon name="check" size={13} /><span>{tuneNote}</span></div>}
          </div>
        )}
        <details className="s-advanced">
          <summary><span>{t.launch.advancedSummary}</span><UiIcon name="chevron" size={15} /></summary>
          <div className="s-advanced-body">
            {field('视觉投影 (mmproj)', <select value={preset.mmprojPath || ''} onChange={(event) => onChange({ ...preset, mmprojPath: event.target.value })}><option value="">不使用</option>{assets.filter((asset) => asset.kind === 'mmproj').map((asset) => <option key={asset.path} value={asset.path}>{asset.name}</option>)}</select>)}
            {field(
              'LoRA 适配器（支持多选）',
              <div className="s-lora-picker">
                <select
                  value=""
                  onChange={(event) => {
                    const selected = event.target.value;
                    if (!selected || preset.loraPaths.includes(selected)) return;
                    onChange({ ...preset, loraPaths: [...preset.loraPaths, selected] });
                  }}
                >
                  <option value="">{preset.loraPaths.length ? '继续添加 LoRA…' : '选择要添加的 LoRA'}</option>
                  {assets
                    .filter((asset) => asset.kind === 'lora' && !preset.loraPaths.includes(asset.path))
                    .map((asset) => (
                      <option key={asset.path} value={asset.path}>
                        {asset.name}
                      </option>
                    ))}
                </select>
                {preset.loraPaths.length > 0 && (
                  <div className="s-lora-chips">
                    {preset.loraPaths.map((loraPath) => {
                      const label = assets.find((asset) => asset.path === loraPath)?.name || loraPath.split(/[\\/]/).pop() || loraPath;
                      const scale = preset.loraScales?.[loraPath] ?? 1;
                      return (
                        <span className="s-path-item s-lora-chip" key={loraPath}>
                          <span className="s-path-text" title={loraPath}>{label}</span>
                          <input
                            type="number"
                            step="0.1"
                            className="s-lora-scale"
                            aria-label={`${label} 缩放权重`}
                            title="LoRA 权重（1.0 使用 --lora，其他值使用 --lora-scaled）"
                            value={scale}
                            onChange={(event) => {
                              const val = Number(event.target.value);
                              if (!Number.isFinite(val)) return;
                              onChange({
                                ...preset,
                                loraScales: { ...(preset.loraScales || {}), [loraPath]: val },
                              });
                            }}
                          />
                          <button
                            type="button"
                            className="s-path-remove"
                            title="移除 LoRA"
                            aria-label={`移除 LoRA ${label}`}
                            onClick={() => {
                              const nextScales = { ...(preset.loraScales || {}) };
                              delete nextScales[loraPath];
                              onChange({ ...preset, loraPaths: preset.loraPaths.filter((item) => item !== loraPath), loraScales: nextScales });
                            }}
                          >
                            <UiIcon name="close" size={14} />
                          </button>
                        </span>
                      );
                    })}
                  </div>
                )}
              </div>,
            )}
            {field(
              'Draft / Speculative 模型',
              <select
                value={preset.draftModelPath || ''}
                onChange={(event) => {
                  const nextPath = event.target.value;
                  if (!nextPath) {
                    onChange({ ...preset, draftModelPath: '', speculativeType: 'none', draftMax: undefined, draftGpuLayers: undefined });
                    return;
                  }
                  const inferred = inferSpeculativeType(nextPath);
                  const isDflash = inferred === 'draft-dflash' || inferred === 'draft-dflash2';
                  onChange({
                    ...preset,
                    draftModelPath: nextPath,
                    speculativeType: inferred,
                    ...(isDflash ? { draftMax: preset.draftMax || 15, draftGpuLayers: preset.draftGpuLayers ?? -1 } : {}),
                  });
                }}
              >
                <option value="">不使用</option>
                {draftModels.map((model) => (
                  <option key={model.path} value={model.path}>{model.name}</option>
                ))}
              </select>,
            )}
            {preset.draftModelPath && (() => {
              const rawSpec = preset.speculativeType || 'draft-simple';
              const baseSpec = rawSpec.split(',')[0] || 'draft-simple';
              const ngramStacked = rawSpec.includes('ngram-mod');
              const buildSpec = (base: string, withNgram: boolean) => (withNgram ? `${base},ngram-mod,ngram-map-k4v` : base);
              return (
              <>
                {field(
                  'Draft 类型',
                  <select
                    value={baseSpec}
                    onChange={(event) => {
                      const nextBase = event.target.value;
                      const isDflash = nextBase === 'draft-dflash' || nextBase === 'draft-dflash2';
                      onChange({
                        ...preset,
                        speculativeType: buildSpec(nextBase, ngramStacked),
                        ...(isDflash ? { draftMax: preset.draftMax || 15, draftGpuLayers: preset.draftGpuLayers ?? -1 } : {}),
                      });
                    }}
                  >
                    <option value="draft-simple">Draft simple</option>
                    <option value="draft-dflash">DFlash (draft-dflash)</option>
                    <option value="draft-dflash2">DFlash2 (draft-dflash2)</option>
                    <option value="draft-eagle3">Eagle3</option>
                    <option value="draft-mtp">MTP</option>
                    <option value="draft-dspark">DSpark</option>
                  </select>,
                  '--spec-type',
                )}
                <div className="s-inline-toggle" title={t.launch.ngramStackDesc}>
                  <div className="s-setting-row-text">
                    <strong>{t.launch.ngramStack}</strong>
                    <small>{t.launch.ngramStackDesc}</small>
                  </div>
                  <label className="s-param-switch">
                    <input
                      type="checkbox"
                      aria-label={t.launch.ngramStack}
                      checked={ngramStacked}
                      onChange={(event) => onChange({ ...preset, speculativeType: buildSpec(baseSpec, event.target.checked) })}
                    />
                    <span aria-hidden="true" />
                  </label>
                </div>
                <div className="s-grid-2">
                  <div className="s-field">
                    <span className="s-field-label"><span>{t.launch.draftMaxLabel}</span><code className="s-field-flag">--spec-draft-n-max</code></span>
                    <input
                      type="number"
                      min="1"
                      placeholder="默认（DFlash 推荐 15）"
                      value={preset.draftMax ?? ''}
                      onChange={(event) => {
                        const raw = event.target.value.trim();
                        if (!raw) { onChange({ ...preset, draftMax: undefined }); return; }
                        const val = Number(raw);
                        if (Number.isInteger(val) && val > 0) onChange({ ...preset, draftMax: val });
                      }}
                    />
                    <div className="s-quick-chips">
                      {[7, 15, 31].map((val) => (
                        <button
                          key={val}
                          type="button"
                          className={`s-chip ${preset.draftMax === val ? 'active' : ''}`}
                          onClick={() => onChange({ ...preset, draftMax: val })}
                        >
                          {val}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="s-field">
                    <span className="s-field-label"><span>{t.launch.draftGpuLabel}</span><code className="s-field-flag">-ngld</code></span>
                    <input
                      type="number"
                      placeholder="默认（推荐 -1 全卸载）"
                      value={preset.draftGpuLayers ?? ''}
                      onChange={(event) => {
                        const raw = event.target.value.trim();
                        if (!raw) { onChange({ ...preset, draftGpuLayers: undefined }); return; }
                        const val = Number(raw);
                        if (Number.isInteger(val)) onChange({ ...preset, draftGpuLayers: val });
                      }}
                    />
                    <div className="s-quick-chips">
                      {[
                        [-1, '全卸载 (-1)'],
                        [0, '仅 CPU (0)'],
                      ].map(([val, label]) => (
                        <button
                          key={val}
                          type="button"
                          className={`s-chip ${preset.draftGpuLayers === val ? 'active' : ''}`}
                          onClick={() => onChange({ ...preset, draftGpuLayers: Number(val) })}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </>
              );
            })()}
            {field('附加参数', <textarea value={preset.extraArgs} onChange={(event) => onChange({ ...preset, extraArgs: event.target.value })} />)}
            <div className="s-field">
              <div className="s-gpu-header">
                <span>计算设备（--device）</span>
                <button type="button" disabled={!selectedEngine || devicesLoading} onClick={() => void detectDevices()}>
                  {devicesLoading ? '检测中…' : '检测可用 GPU'}
                </button>
              </div>
              {devicesError && <small className="s-command-error">{devicesError}</small>}
              {devices.length > 0 && (
                <div className="s-device-list">
                  {devices.map((dev) => (
                    <label key={dev.id} className="s-device-item">
                      <input
                        type="checkbox"
                        checked={selectedDevices.includes(dev.id)}
                        onChange={() => toggleDevice(dev.id)}
                      />
                      <strong>{dev.id}</strong>
                      <small title={dev.label}>{dev.label}</small>
                    </label>
                  ))}
                </div>
              )}
            </div>
            <div className="s-preset-transfer">
              <button type="button" onClick={onImport}>{t.launch.importPreset}</button>
              <button type="button" onClick={onExport}>{t.launch.exportPreset}</button>
            </div>
          </div>
        </details>
      </section>
      <section className="s-card s-net-card">
        <h2 className="s-section-title"><UiIcon name="network" />{t.launch.network}</h2>
        <div className="s-net-row">
          {field(
            t.launch.listenHost,
            <select value={preset.host} onChange={(event) => onChange({ ...preset, host: event.target.value })}>
              <option value="127.0.0.1">{t.launch.localOnly}</option>
              <option value="0.0.0.0">{t.launch.lanMode}</option>
            </select>,
          )}
          {field(
            t.launch.port,
            <NumericInput ariaLabel={t.launch.port} value={preset.port} onCommit={(port) => onChange({ ...preset, port })} />,
          )}
        </div>
        {field(
          t.launch.apiKey,
          <div className="s-password-wrap">
            <input
              type={showApiKey ? 'text' : 'password'}
              value={preset.apiKey}
              placeholder={preset.host === '0.0.0.0' ? t.launch.apiKeyLanPlaceholder : t.launch.apiKeyOptional}
              onChange={(event) => onChange({ ...preset, apiKey: event.target.value })}
            />
            <button
              type="button"
              className="s-password-toggle"
              aria-label={showApiKey ? 'Hide API Key' : 'Show API Key'}
              title={showApiKey ? 'Hide API Key' : 'Show API Key'}
              onClick={() => setShowApiKey((prev) => !prev)}
            >
              <UiIcon name={showApiKey ? 'eye-off' : 'eye'} size={15} />
            </button>
          </div>,
        )}
        <div className="s-endpoint-summary">
          <div className="s-endpoint-row">
            <span>{t.launch.endpointUrl}</span>
            <div className="s-endpoint-val">
              <code title={`${endpointBase}/v1`}>{endpointBase}/v1</code>
              <button
                type="button"
                className="s-endpoint-copy"
                title={copiedEndpoint ? '✓' : t.common.copy}
                aria-label={t.common.copy}
                onClick={() => void copyEndpoint()}
              >
                <UiIcon name={copiedEndpoint ? 'check' : 'copy'} size={13} />
              </button>
            </div>
          </div>
          <div className="s-endpoint-row">
            <span>{t.launch.endpointMode}</span>
            <strong title={preset.launchMode === 'router' ? (preset.modelsDir || '') : (selectedModel?.name || '')}>
              {preset.launchMode === 'router'
                ? `${t.launch.routerMode} · ${preset.modelsMax ?? 2}`
                : `${t.launch.singleMode} · ${selectedModel ? selectedModel.name : '—'}`}
            </strong>
          </div>
          <div className="s-endpoint-row">
            <span>{t.launch.endpointScope}</span>
            <strong>{preset.host === '0.0.0.0' ? t.launch.scopeLan : t.launch.scopeLocal}</strong>
          </div>
          <div className="s-endpoint-row">
            <span>{t.launch.endpointStatus}</span>
            <span className={`s-endpoint-badge ${state.phase}`}>
              {state.phase === 'ready' ? '运行中' : state.phase === 'starting' ? '启动中' : state.phase === 'failed' ? '异常' : '未启动'}
            </span>
          </div>
        </div>
      </section>
    </div>
    <div className="s-lower-tabs" role="tablist" aria-label="下方工作区视图">
      <div className="s-mode-switch">
        <button type="button" role="tab" aria-selected={lowerTab === 'both'} className={lowerTab === 'both' ? 'active' : ''} onClick={() => setLowerTab('both')}>全部显示</button>
        <button type="button" role="tab" aria-selected={lowerTab === 'params'} className={lowerTab === 'params' ? 'active' : ''} onClick={() => setLowerTab('params')}>{t.official.title}</button>
        <button type="button" role="tab" aria-selected={lowerTab === 'command'} className={lowerTab === 'command' ? 'active' : ''} onClick={() => setLowerTab('command')}>{t.command.title}</button>
      </div>
    </div>
    {(lowerTab === 'both' || lowerTab === 'params') && <OfficialParameters engine={engines.find((engine) => engine.id === preset.engineId)} preset={preset} onChange={onChange} />}
    {(lowerTab === 'both' || lowerTab === 'command') && <CommandSummary key={preset.id} preset={preset} executable={engines.find((engine) => engine.id === preset.engineId)?.executablePath || 'llama-server.exe'} onApply={onChange} />}
    {cmdModalOpen && (
      <div className="s-model-modal" role="dialog" aria-modal="true" aria-label={t.launch.fromCommand} onClick={() => setCmdModalOpen(false)}>
        <section className="s-shortcuts-modal" onClick={(e) => e.stopPropagation()}>
          <header>
            <div>
              <h2>{t.launch.fromCommandTitle}</h2>
              <p>{t.launch.fromCommandDesc}</p>
            </div>
            <button type="button" className="s-close" aria-label={t.common.cancel} onClick={() => setCmdModalOpen(false)}>
              <UiIcon name="close" size={18} />
            </button>
          </header>
          <label className="s-field">
            <span className="s-field-label"><span>{t.launch.presetName}</span></span>
            <input type="text" value={cmdName} placeholder={t.launch.presetNamePlaceholder} onChange={(e) => setCmdName(e.target.value)} />
          </label>
          <label className="s-field">
            <span className="s-field-label"><span>llama-server CLI</span></span>
            <textarea rows={5} spellCheck={false} value={cmdText} placeholder={t.launch.fromCommandPlaceholder} onChange={(e) => { setCmdText(e.target.value); if (cmdError) setCmdError(''); }} />
          </label>
          {cmdError && <small className="s-command-error">{cmdError}</small>}
          <div className="s-command-actions">
            <button type="button" onClick={() => setCmdModalOpen(false)}>{t.common.cancel}</button>
            <button type="button" className="primary" onClick={createPresetFromCommand}>{t.launch.createPresetBtn}</button>
          </div>
        </section>
      </div>
    )}
  </>;
}
