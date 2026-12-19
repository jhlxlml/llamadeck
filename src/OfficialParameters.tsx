import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { canonicalFlag, normalizeOfficialArgs } from './command-model';
import type { Engine, ParameterDefinition, Preset } from './types';
import UiIcon from './UiIcon';
import { commonOfficialOptions, parameterGroups, parameterTemplates, type OptionGroupId } from './official-options';
import { officialViews } from './official-view-state';
import { useI18n } from './i18n-context';

const structuredFlags = new Set([
  '--model', '--model-draft', '--spec-type', '--ctx-size', '--gpu-layers', '--parallel',
  '--temp', '--host', '--port', '--api-key', '--mmproj', '--lora',
]);
const capabilityCache = new Map<string, ParameterDefinition[]>();

function choicesFrom(definition: ParameterDefinition) {
  const hint = definition.valueHint?.replace(/[<>\[\]]/g, '') || '';
  return hint.includes('|') ? hint.split('|').map((value) => value.trim()).filter(Boolean) : undefined;
}
function validateValue(flag: string, value: string, choices?: string[]) {
  if (choices && value && !choices.includes(value)) return '请选择当前版本支持的选项';
  if (!value) return '请输入参数值';
  const number = Number(value);
  if (['--top-p', '--min-p'].includes(flag) && (!Number.isFinite(number) || number < 0 || number > 1)) return '范围应为 0–1';
  if (['--repeat-penalty', '--dry-multiplier', '--temp'].includes(flag) && (!Number.isFinite(number) || number < 0)) return '数值不能小于 0';
  if (['--parallel', '--threads', '--threads-batch'].includes(flag) && (!Number.isInteger(number) || number < -1)) return '请输入不小于 -1 的整数（-1 自动）';
  if (['--batch-size', '--ubatch-size'].includes(flag) && (!Number.isInteger(number) || number < 1)) return '请输入不小于 1 的整数';
  if (flag === '--top-k' && (!Number.isInteger(number) || number < 0)) return '请输入不小于 0 的整数';
  if (flag === '--n-predict' && (!Number.isInteger(number) || number < -2)) return '请输入不小于 -2 的整数';
  return '';
}

export default function OfficialParameters({
  engine,
  preset,
  onChange,
}: {
  engine?: Engine;
  preset: Preset;
  onChange: (preset: Preset) => void;
}) {
  const { t } = useI18n();
  const [supported, setSupported] = useState<ParameterDefinition[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadedEngineId, setLoadedEngineId] = useState('');
  const { query, showAll, open } = useSyncExternalStore(officialViews.subscribe, () => officialViews.get(preset.id), () => officialViews.get(preset.id));
  const [groupFilter, setGroupFilter] = useState<'all' | OptionGroupId>('all');
  const setQuery = (query: string) => officialViews.update(preset.id, { query });
  const setShowAll = (showAll: boolean) => officialViews.update(preset.id, { showAll });
  const [error, setError] = useState('');
  const requestId = useRef(0);
  const currentPreset = useRef(preset);
  currentPreset.current = preset;
  const engineKey = engine ? `${engine.path}|${engine.executablePath || ''}|${engine.version || ''}` : '';
  const annotateOptions = (options: ParameterDefinition[]) => {
    const current = currentPreset.current;
    if (current.engineId !== engine?.id) return;
    const officialArgs = normalizeOfficialArgs(current.officialArgs);
    for (const definition of options) for (const alias of [definition.flag, ...(definition.aliases || [])]) {
      const normalized = canonicalFlag(alias);
      if (officialArgs[normalized]) officialArgs[normalized] = { ...officialArgs[normalized], takesValue: definition.takesValue };
    }
    if (JSON.stringify(officialArgs) !== JSON.stringify(current.officialArgs)) onChange({ ...current, officialArgs });
  };

  const load = async (force = false) => {
    if (!engine) return;
    const id = ++requestId.current;
    const cached = capabilityCache.get(engineKey);
    if (cached && !force) { setSupported(cached); setLoadedEngineId(engine.id); setLoading(false); setError(''); annotateOptions(cached); return; }
    setLoading(true);
    setError('');
    try {
      const options = await window.llama.engineOptions(engine, force);
      if (id !== requestId.current) return;
      capabilityCache.set(engineKey, options);
      setSupported(options);
      setLoadedEngineId(engine.id);
      annotateOptions(options);
    } catch (reason) {
      if (id !== requestId.current) return;
      setError(String(reason));
      setSupported([]);
    } finally {
      if (id === requestId.current) setLoading(false);
    }
  };

  useEffect(() => {
    setSupported([]);
    setLoadedEngineId('');
    setError('');
    if (engine) void load();
    else setLoading(false);
    return () => { requestId.current++; };
    // The selected engine id is the capability cache key.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [engineKey]);

  const definitions = useMemo(() => {
    const supportedMap = new Map<string, ParameterDefinition>();
    for (const item of supported) for (const flag of [item.flag, ...(item.aliases || [])]) supportedMap.set(flag, item);
    const common = commonOfficialOptions
      .filter((item) => !supported.length || supportedMap.has(item.flag))
      .map((item) => ({ ...item, definition: supportedMap.get(item.flag), common: true }));
    const commonFlags = new Set(common.flatMap((item) => [item.flag, item.definition?.flag || '', ...(item.definition?.aliases || [])]));
    const remaining = supported
      .filter((item) => !commonFlags.has(item.flag) && !structuredFlags.has(item.flag))
      .map((definition) => ({
        flag: definition.flag,
        label: definition.description || definition.flag,
        defaultValue: definition.takesValue ? definition.defaultValue || '' : '',
        range: definition.range || definition.valueHint || (definition.takesValue ? '按当前版本 --help' : '开关参数'),
        choices: choicesFrom(definition),
        group: undefined as OptionGroupId | undefined,
        step: undefined,
        definition,
        common: false,
      }));
    const baseList = showAll ? [...common, ...remaining] : common;
    const grouped = groupFilter === 'all' ? baseList : baseList.filter((item) => item.group === groupFilter);
    const keyword = query.trim().toLowerCase();
    return keyword ? grouped.filter((item) => `${item.flag} ${item.label}`.toLowerCase().includes(keyword)) : grouped;
  }, [query, showAll, supported, groupFilter]);

  const setOption = (flag: string, enabled: boolean, value: string) => {
    const item = definitions.find((entry) => entry.flag === flag);
    const takesValue = item?.definition ? item.definition.takesValue : flag !== '--reasoning-preserve';
    if (!takesValue && flag !== '--reasoning-preserve') value = '';
    const next = { ...preset, officialArgs: { ...preset.officialArgs, [flag]: { enabled, value, takesValue } } };
    if (enabled && flag === '--parallel') next.parallel = value.trim() ? Number(value) : NaN;
    if (enabled && flag === '--temp') next.temperature = value.trim() ? Number(value) : NaN;
    onChange(next);
  };

  const normalizedOptions = normalizeOfficialArgs(preset.officialArgs);
  const supportedFlags = new Set(supported.flatMap(item => [item.flag, ...(item.aliases || [])]).map(canonicalFlag));
  const unsupported = loadedEngineId === engine?.id && supported.length ? Object.entries(normalizedOptions).filter(([flag, item]) => item.enabled && !supportedFlags.has(flag)) : [];
  const enabledCount = Object.entries(normalizedOptions).filter(([flag, item]) => item?.enabled && (!structuredFlags.has(flag) || ['--parallel', '--temp'].includes(flag))).length;

  return <section className={`s-card s-official ${open ? 'open' : ''}`}>
    <button type="button" className="s-official-summary" aria-expanded={open} onClick={() => officialViews.update(preset.id, { open: !open })}><span><b className="s-section-title"><UiIcon name="tune" />{t.official.title}</b><small>{t.official.subtitle}</small></span><span className="s-official-badge">{enabledCount} {t.official.enabledSuffix}</span><UiIcon name="chevron" size={17} /></button>
    {open && <div className="s-official-body">
      <div className="s-template-bar" role="group" aria-label={t.official.quickTemplates}>
        <span className="s-template-label"><UiIcon name="sparkles" size={13} />{t.official.quickTemplates}</span>
        {parameterTemplates.map((tpl) => (
          <button
            key={tpl.id}
            type="button"
            className="s-template-chip"
            title={tpl.description}
            onClick={() => onChange(tpl.apply(preset))}
          >
            {tpl.label}
          </button>
        ))}
      </div>
      <div className="s-group-tabs" role="tablist" aria-label="Categories">
        <button type="button" role="tab" aria-selected={groupFilter === 'all'} className={groupFilter === 'all' ? 'active' : ''} onClick={() => setGroupFilter('all')}>{t.official.allGroups}</button>
        {parameterGroups.map((group) => (
          <button key={group.id} type="button" role="tab" aria-selected={groupFilter === group.id} className={groupFilter === group.id ? 'active' : ''} onClick={() => setGroupFilter(group.id)}>
            {group.label}
          </button>
        ))}
      </div>
      <div className="s-official-toolbar">
        <div className="s-toolbar-search">
          <UiIcon name="search" size={14} />
          <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder={t.official.searchPlaceholder} />
        </div>
        <label className="s-param-switch s-gpu-switch">
          <input type="checkbox" checked={showAll} onChange={(event) => setShowAll(event.target.checked)} />
          <span aria-hidden="true" />
          <em>{t.official.showAll}</em>
        </label>
        <button type="button" disabled={!engine || loading} onClick={() => void load(true)}>
          <UiIcon name="refresh" size={14} />
          {loading ? t.official.reading : t.official.reloadHelp}
        </button>
      </div>
    {!engine && <p className="s-param-message">{t.official.selectEngineHint}</p>}
    {engine && loadedEngineId !== engine.id && loading && <p className="s-param-message">正在读取 {engine.name} 支持的参数，不会阻塞页面操作…</p>}
    {error && <p className="s-param-error">读取失败：{error}</p>}
    {unsupported.length > 0 && <div className="s-param-error" role="alert"><p>当前引擎不支持以下已启用参数，请关闭后再启动：</p>{unsupported.map(([flag, option]) => <button key={flag} onClick={() => onChange({ ...preset, officialArgs: { ...normalizedOptions, [flag]: { ...option, enabled: false } } })}>关闭 {flag}</button>)}</div>}
    <div className="s-param-list">
      {definitions.map((item) => {
        const current = normalizedOptions[item.flag] || { enabled: false, value: item.defaultValue };
        const takesValue = item.definition ? item.definition.takesValue : item.flag !== '--reasoning-preserve';
        const valueError = current.enabled && (takesValue || item.flag === '--reasoning-preserve') ? validateValue(item.flag, current.value, item.choices) : '';
        return <div className={`s-param-row ${current.enabled ? 'enabled' : ''} ${valueError ? 'invalid' : ''}`} key={item.flag}>
          <div className="s-param-name"><b>{item.label}</b><code>{item.flag}</code></div>
          <div className="s-param-control">
            {item.choices ? <select aria-invalid={Boolean(valueError)} disabled={!current.enabled} value={current.value || item.defaultValue} onChange={(event) => setOption(item.flag, true, event.target.value)}>{item.choices.map((choice) => <option key={choice}>{choice}</option>)}</select>
              : takesValue ? <input aria-invalid={Boolean(valueError)} disabled={!current.enabled} type={item.definition?.type === 'string' ? 'text' : 'number'} step={item.step || '1'} value={current.value ?? item.defaultValue} onChange={(event) => setOption(item.flag, true, event.target.value)} />
                : <span className="s-flag-only">无需参数值</span>}
          </div>
          <small className={`s-param-range ${valueError ? 'error' : ''}`}>{valueError || item.range}</small>
          <label className="s-param-switch" title={current.enabled ? '关闭参数' : '启用参数'}><input type="checkbox" aria-label={`${current.enabled ? '关闭' : '启用'} ${item.flag}`} checked={current.enabled} onChange={(event) => setOption(item.flag, event.target.checked, current.value || item.defaultValue)} /><span aria-hidden="true" /><em>{current.enabled ? '开' : '关'}</em></label>
        </div>;
      })}
      {!definitions.length && !loading && <p className="s-param-message">没有匹配的参数。</p>}
    </div></div>}
  </section>;
}
