import { useEffect, useState } from 'react';
import type { Asset, Engine, Model, Preset, PreflightCheck, ServerState } from './types';
import CommandSummary from './CommandSummary';
import OfficialParameters from './OfficialParameters';
import ModelPicker from './ModelPicker';
import UiIcon from './UiIcon';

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
  const problems = checks.filter((check) => !check.ok);
  return <div className={`s-preflight ${problems.length ? 'has-problems' : 'ok'}`}>
    <div className="s-preflight-summary"><span className="s-preflight-dot" />{loading ? '检查中…' : problems.length ? `${problems.length} 项启动检查需要处理` : '启动前检查通过'}{problems.length > 0 && <details><summary>查看建议</summary><div className="s-preflight-details">{problems.map((check) => <div key={check.name} className="s-preflight-item"><b>{check.name}</b><span>{check.detail}</span>{check.advice && <small>{check.advice}</small>}</div>)}</div></details>}</div>
  </div>;
}

export default function LaunchView({ preset, presets, dirty, engines, directories, primaryModels, draftModels, assets, state, onChange, onSelectPreset, onNew, onDuplicate, onDelete, onSave, onClearEngine, onImport, onExport }: { preset: Preset; presets: Preset[]; dirty: boolean; engines: Engine[]; directories: string[]; primaryModels: Model[]; draftModels: Model[]; assets: Asset[]; state: ServerState; onChange: (preset: Preset) => void; onSelectPreset: (preset: Preset) => void; onNew: () => void; onDuplicate: () => void; onDelete: (preset: Preset) => void; onSave: () => void; onClearEngine: () => void; onImport: () => void; onExport: () => void }) {
  const field = (label: string, child: React.ReactNode) => <label className="s-field"><span>{label}</span>{child}</label>;
  const selectedEngine = engines.find((engine) => engine.id === preset.engineId);
  const [showApiKey, setShowApiKey] = useState(false);
  const [devices, setDevices] = useState<{ id: string; label: string }[]>([]);
  const [devicesLoading, setDevicesLoading] = useState(false);
  const [devicesError, setDevicesError] = useState('');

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
  const suggestedMmproj = (() => {
    if (!selectedModel || preset.mmprojPath) return undefined;
    const modelDir = selectedModel.path.replace(/[\\/][^\\/]+$/, '').toLowerCase();
    return assets.find(
      (asset) => asset.kind === 'mmproj' && asset.path.replace(/[\\/][^\\/]+$/, '').toLowerCase() === modelDir,
    );
  })();
  const kvBytesFor = (type: string) => {
    const t = type.toLowerCase();
    if (t === 'f32') return 4;
    if (t.startsWith('q8')) return 1.06;
    if (t.startsWith('q5')) return 0.68;
    if (t.startsWith('q4') || t.startsWith('iq4')) return 0.56;
    return 2;
  };
  const kType = preset.officialArgs['--cache-type-k']?.enabled ? preset.officialArgs['--cache-type-k'].value : 'f16';
  const vType = preset.officialArgs['--cache-type-v']?.enabled ? preset.officialArgs['--cache-type-v'].value : 'f16';
  const parallelSlots = preset.officialArgs['--parallel']?.enabled && preset.parallel > 0 ? preset.parallel : 1;
  const weightMB = selectedModel ? Math.ceil(selectedModel.size / 1048576) : 0;
  const exactKv = Boolean(selectedModel?.blockCount && selectedModel?.kvHeads && selectedModel?.headDim);
  const kvMB = selectedModel
    ? exactKv
      ? Math.ceil(
          (selectedModel.blockCount! *
            selectedModel.kvHeads! *
            selectedModel.headDim! *
            (preset.contextSize || 4096) *
            (kvBytesFor(kType) + kvBytesFor(vType)) *
            parallelSlots) /
            1048576,
        )
      : Math.ceil((preset.contextSize || 4096) * 0.04 * ((kvBytesFor(kType) + kvBytesFor(vType)) / 4) * parallelSlots)
    : 0;
  const totalEstMB = weightMB + kvMB;
  return <>
    <div className="s-preset-bar">
      <button className="s-new-preset" onClick={onNew}><UiIcon name="plus" size={15} />新建配置</button>
      <button type="button" className="s-new-preset" onClick={onDuplicate} title="复制当前配置为新副本"><UiIcon name="copy" size={14} />复制配置</button>
      {presets.map((item) => (
        <div key={item.id} className={`s-preset ${item.id === preset.id ? 'active' : ''}`}>
          <button onClick={() => onSelectPreset(item)}>
            {item.id === preset.id ? (preset.name || item.name) : item.name}
            {item.id === preset.id && dirty && <span className="s-preset-dot" title="有未保存修改" />}
          </button>
          <button className="s-preset-remove" title="删除配置" aria-label={`删除配置 ${item.name}`} onClick={() => onDelete(item)}><UiIcon name="close" size={13} /></button>
        </div>
      ))}
      <div className="s-preset-rename">
        <input
          type="text"
          value={preset.name}
          placeholder="配置名称"
          aria-label="当前配置名称"
          title="修改当前配置名称，按 Enter 或点击保存生效"
          onChange={(event) => onChange({ ...preset, name: event.target.value })}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              onSave();
            }
          }}
        />
        {dirty && (
          <button type="button" className="primary s-preset-quick-save" onClick={onSave}>
            <UiIcon name="save" size={13} />
            保存
          </button>
        )}
      </div>
    </div>
    <div className="s-launch">
      <section className="s-card s-core">
        <div className="s-section-heading">
          <h2 className="s-section-title"><UiIcon name="sliders" />运行配置</h2>
          <div className="s-mode-switch" role="tablist" aria-label="启动模式">
            <button
              type="button"
              role="tab"
              aria-selected={(preset.launchMode || 'single') === 'single'}
              className={(preset.launchMode || 'single') === 'single' ? 'active' : ''}
              onClick={() => onChange({ ...preset, launchMode: 'single' })}
            >
              单模型
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={preset.launchMode === 'router'}
              className={preset.launchMode === 'router' ? 'active' : ''}
              onClick={() => onChange({ ...preset, launchMode: 'router', modelsDir: preset.modelsDir || directories[0] || '' })}
            >
              多模型路由
            </button>
          </div>
        </div>
        {field('引擎', <div className="s-inline"><select value={preset.engineId} onChange={(event) => onChange({ ...preset, engineId: event.target.value })}><option value="">选择 llama-server</option>{engines.map((engine) => <option key={engine.id} value={engine.id}>{engine.name} · {(engine.kind || 'unknown').toUpperCase()}{!engine.valid ? ' · 无效' : ''}</option>)}</select><button onClick={onClearEngine}>清除</button></div>)}
        {preset.launchMode === 'router' ? (
          <div className="s-router-fields">
            {field(
              '路由模型目录（--models-dir）',
              <select value={preset.modelsDir || ''} onChange={(event) => onChange({ ...preset, modelsDir: event.target.value })}>
                <option value="">选择已添加的模型目录</option>
                {directories.map((dir) => (
                  <option key={dir} value={dir}>{dir}</option>
                ))}
              </select>,
            )}
            {field(
              '最大同时常驻模型数（--models-max）',
              <NumericInput
                value={preset.modelsMax ?? 2}
                onCommit={(modelsMax) => onChange({ ...preset, modelsMax: Math.max(1, Math.round(modelsMax)) })}
              />,
            )}
          </div>
        ) : (
          <>
            <div className="s-field"><span>主模型</span><ModelPicker models={primaryModels} value={preset.modelPath} onChange={(modelPath) => onChange({ ...preset, modelPath })} /></div>
            {suggestedMmproj && (
              <div className="s-asset-hint" role="status">
                <span className="s-asset-hint-text"><UiIcon name="sparkles" size={15} /><span>检测到同目录视觉投影：<strong>{suggestedMmproj.name}</strong></span></span>
                <button type="button" onClick={() => onChange({ ...preset, mmprojPath: suggestedMmproj.path })}>
                  一键绑定 mmproj
                </button>
              </div>
            )}
          </>
        )}
        <div className="s-grid">
          {field(
            '上下文',
            <NumericInput
              value={preset.contextSize}
              onCommit={(contextSize, raw) =>
                onChange({
                  ...preset,
                  contextSize,
                  officialArgs: { ...preset.officialArgs, '--ctx-size': { enabled: true, value: raw } },
                })
              }
            />,
          )}
          <div className="s-field">
            <div className="s-gpu-header">
              <span>GPU 层数</span>
              <label className="s-param-switch s-gpu-switch" title={preset.officialArgs['--gpu-layers']?.enabled === false ? '启用 GPU 层数参数' : '关闭 GPU 层数参数'}>
                <input
                  type="checkbox"
                  aria-label="启用 GPU 层数参数"
                  checked={preset.officialArgs['--gpu-layers']?.enabled !== false}
                  onChange={(event) =>
                    onChange({
                      ...preset,
                      officialArgs: { ...preset.officialArgs, '--gpu-layers': { enabled: event.target.checked, value: String(preset.gpuLayers) } },
                    })
                  }
                />
                <span aria-hidden="true" />
                <em>{preset.officialArgs['--gpu-layers']?.enabled === false ? '关' : '开'}</em>
              </label>
            </div>
            <NumericInput
              ariaLabel="GPU 层数"
              value={preset.gpuLayers}
              disabled={preset.officialArgs['--gpu-layers']?.enabled === false}
              onCommit={(gpuLayers) => {
                const current = preset.officialArgs['--gpu-layers'];
                onChange({
                  ...preset,
                  gpuLayers,
                  ...(current ? { officialArgs: { ...preset.officialArgs, '--gpu-layers': { ...current, value: String(gpuLayers) } } } : {}),
                });
              }}
            />
          </div>
          {field(
            '端口',
            <NumericInput value={preset.port} onCommit={(port) => onChange({ ...preset, port })} />,
          )}
        </div>
        {selectedModel && (
          <div className="s-mem-budget" title="启发式粗估，不含框架开销与具体 GPU 架构差异">
            <div className="s-mem-budget-head">
              <span>{exactKv ? '架构级内存/显存估算' : '内存/显存粗估'}：<strong>{(totalEstMB / 1024).toFixed(1)} GB</strong></span>
              <small>权重 {(weightMB / 1024).toFixed(1)} GB + KV 缓存约 {(kvMB / 1024).toFixed(2)} GB</small>
            </div>
            <div className="s-progress-track">
              <div className="s-progress-fill" style={{ width: `${Math.min(100, Math.round((weightMB / Math.max(1, totalEstMB)) * 100))}%` }} />
              <div className="s-progress-fill secondary" style={{ width: `${Math.min(100, Math.round((kvMB / Math.max(1, totalEstMB)) * 100))}%` }} />
            </div>
          </div>
        )}
      </section>
      <section className="s-card"><h2 className="s-section-title"><UiIcon name="network" />网络</h2>
        {field('监听地址', <select value={preset.host} onChange={(event) => onChange({ ...preset, host: event.target.value })}><option value="127.0.0.1">仅本机 127.0.0.1</option><option value="0.0.0.0">局域网 0.0.0.0</option></select>)}
        {field(
          'API Key',
          <div className="s-password-wrap">
            <input
              type={showApiKey ? 'text' : 'password'}
              value={preset.apiKey}
              placeholder={preset.host === '0.0.0.0' ? '局域网模式必填' : '可选'}
              onChange={(event) => onChange({ ...preset, apiKey: event.target.value })}
            />
            <button
              type="button"
              className="s-password-toggle"
              aria-label={showApiKey ? '隐藏 API Key' : '显示 API Key'}
              title={showApiKey ? '隐藏 API Key' : '显示 API Key'}
              onClick={() => setShowApiKey((prev) => !prev)}
            >
              <UiIcon name={showApiKey ? 'eye-off' : 'eye'} size={15} />
            </button>
          </div>,
        )}
        <details className="s-advanced"><summary><span>高级选项（mmproj / LoRA / Draft / 设备）</span><UiIcon name="chevron" size={15} /></summary>
          <div className="s-advanced-body">
          {field('配置名称', <input value={preset.name} onChange={(event) => onChange({ ...preset, name: event.target.value })} />)}
          <div className="s-preset-transfer"><button type="button" onClick={onImport}>导入单个配置</button><button type="button" onClick={onExport}>导出当前配置</button></div>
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
          {field('Draft / Speculative 模型', <select value={preset.draftModelPath || ''} onChange={(event) => onChange({ ...preset, draftModelPath: event.target.value, speculativeType: event.target.value ? (preset.speculativeType || 'draft-simple') : 'none' })}><option value="">不使用</option>{draftModels.map((model) => <option key={model.path} value={model.path}>{model.name}</option>)}</select>)}
          {preset.draftModelPath && field('Draft 类型', <select value={preset.speculativeType || 'draft-simple'} onChange={(event) => onChange({ ...preset, speculativeType: event.target.value as Preset['speculativeType'] })}><option value="draft-simple">Draft simple</option><option value="draft-eagle3">Eagle3</option><option value="draft-mtp">MTP</option><option value="draft-dflash">DFlash</option><option value="draft-dspark">DSpark</option></select>)}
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
          </div>
        </details>
        <button className={`s-save-preset ${dirty ? 'primary' : ''}`} onClick={onSave}><UiIcon name="save" size={16} />{dirty ? '保存修改' : '保存当前配置'}</button>
      </section>
    </div>
    <OfficialParameters engine={engines.find((engine) => engine.id === preset.engineId)} preset={preset} onChange={onChange} />
    <CommandSummary key={preset.id} preset={preset} executable={engines.find((engine) => engine.id === preset.engineId)?.executablePath || 'llama-server.exe'} onApply={onChange} />
  </>;
}
