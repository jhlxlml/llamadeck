import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import type { InstancePoolSnapshot, Model, Preset, ServerSlot, ServerState, SystemStats } from './types';
import UiIcon from './UiIcon';
import RuntimeLogs, { logLineLevel, type LogLevelFilter } from './RuntimeLogs';
import { serviceStatus } from './runtime-status';
import { runtimeLogs, runtimeSpeed, runtimeTraffic } from './runtime-log-store';
import { diagnoseFailure } from './startup-diagnostics';
import { useI18n } from './i18n-context';

const formatMB = (mb: number) => (mb >= 1024 ? `${(mb / 1024).toFixed(1)} GB` : `${mb} MB`);

export default function ServerView({
  state,
  pool,
  preset,
  presets = [],
  models,
  apiEndpoint,
  onStart,
  onStartPreset,
  onStop,
  onSelectInstance,
  onStopAll,
  onRestart,
  onOpenWebUI,
  onCopy,
  onClearLogs,
  onOpenLogs,
  onClearDiskLogs,
}: {
  state: ServerState;
  pool?: InstancePoolSnapshot;
  preset: Preset;
  presets?: Preset[];
  models: Model[];
  apiEndpoint: string;
  onStart: () => void;
  onStartPreset?: (target: Preset) => void;
  onStop: (id?: string) => void;
  onSelectInstance?: (id: string) => void;
  onStopAll?: () => void;
  onRestart: () => void;
  onOpenWebUI: () => void;
  onCopy: (text: string, label: string) => void;
  onClearLogs: () => void;
  onOpenLogs: () => void;
  onClearDiskLogs: () => void;
}) {
  const { t } = useI18n();
  const model =
    models.find((item) => item.path === preset.modelPath)?.name.replace(/\.gguf$/i, '') ||
    preset.modelPath?.split(/[\\/]/).pop()?.replace(/\.gguf$/i, '') ||
    'your-model';
  const status = serviceStatus(state);
  const curl = `curl.exe ${apiEndpoint}/chat/completions ^\n  -H "Content-Type: application/json"${preset.apiKey ? ' ^\n  -H "Authorization: Bearer <API_KEY>"' : ''} ^\n  -d "{\\"model\\":\\"${model}\\",\\"messages\\":[{\\"role\\":\\"user\\",\\"content\\":\\"Hello\\"}]}"`;
  const pythonSnippet = `from openai import OpenAI\n\nclient = OpenAI(base_url="${apiEndpoint}", api_key="${preset.apiKey ? '<API_KEY>' : 'no-key'}")\nresp = client.chat.completions.create(\n    model="${model}",\n    messages=[{"role": "user", "content": "Hello"}]\n)\nprint(resp.choices[0].message.content)`;
  const clientConfigSnippet = JSON.stringify({ provider: 'openai-compatible', baseUrl: apiEndpoint, apiKey: preset.apiKey ? '<API_KEY>' : 'no-key', model }, null, 2);
  const cherrySnippet = `API Host: ${apiEndpoint}\nModel ID: ${model}\nAPI Key: ${preset.apiKey ? '<API_KEY>' : 'no-key'}`;
  const continueSnippet = `models:\n  - name: ${model}\n    provider: openai\n    model: ${model}\n    apiBase: ${apiEndpoint}\n    apiKey: ${preset.apiKey ? '<API_KEY>' : 'no-key'}`;
  const clineSnippet = JSON.stringify({ apiProvider: 'openai', openAiBaseUrl: apiEndpoint, openAiApiKey: preset.apiKey ? '<API_KEY>' : 'no-key', openAiModelId: model }, null, 2);
  const diagnostic = state.diagnostic;
  const [now, setNow] = useState(Date.now());
  const [stats, setStats] = useState<SystemStats | null>(null);
  const [slots, setSlots] = useState<ServerSlot[]>([]);
  const [logFilter, setLogFilter] = useState<LogLevelFilter>('all');
  const [logKeyword, setLogKeyword] = useState('');
  const [copiedKey, setCopiedKey] = useState('');
  const liveSpeed = useSyncExternalStore(runtimeSpeed.subscribe, runtimeSpeed.getSnapshot, runtimeSpeed.getSnapshot);
  const apiTraffic = useSyncExternalStore(runtimeTraffic.subscribe, runtimeTraffic.getSnapshot, runtimeTraffic.getSnapshot);
  const rawLogs = useSyncExternalStore(runtimeLogs.subscribe, runtimeLogs.getSnapshot, runtimeLogs.getSnapshot);
  const logStats = useMemo(() => {
    let errors = 0;
    let warnings = 0;
    const lines = rawLogs ? rawLogs.split(/\r?\n/) : [];
    for (const line of lines) {
      const lv = logLineLevel(line);
      if (lv === 'error') errors += 1;
      else if (lv === 'warning') warnings += 1;
    }
    const tail = lines.slice(-60).join('\n');
    const liveDiag = errors > 0 && /out of memory|cudaMalloc|failed to allocate|cublas|slot.*full|jinja|chat template/i.test(tail)
      ? diagnoseFailure(tail)
      : null;
    return { errors, warnings, liveDiag };
  }, [rawLogs]);

  const handleCopy = (key: string, text: string, label: string) => {
    onCopy(text, label);
    setCopiedKey(key);
    window.setTimeout(() => setCopiedKey((cur) => (cur === key ? '' : cur)), 1500);
  };

  useEffect(() => {
    if (state.status !== 'ready' && state.status !== 'starting') return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [state.status]);

  useEffect(() => {
    if (state.status !== 'ready' && state.status !== 'starting') {
      setStats(null);
      setSlots([]);
      return;
    }
    let active = true;
    const poll = async () => {
      try {
        if (typeof window.llama?.serverStats === 'function') {
          const next = await window.llama.serverStats();
          if (active) setStats(next);
        }
        if (state.status === 'ready' && typeof window.llama?.serverSlots === 'function') {
          const nextSlots = await window.llama.serverSlots();
          if (active) setSlots(nextSlots);
        }
      } catch {}
    };
    void poll();
    const timer = window.setInterval(() => void poll(), 3000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [state.status, state.pid]);

  const uptime = state.startedAt ? Math.max(0, Math.floor((now - state.startedAt) / 1000)) : 0;
  const phase =
    state.phase === 'stopping'
      ? '正在停止服务'
      : state.health?.status === 'degraded'
        ? state.health.message
        : state.phase === 'loading-model'
          ? '正在加载模型'
          : state.phase === 'initializing-gpu'
            ? '正在初始化 GPU'
            : state.phase === 'ready'
              ? '服务健康，可正常使用'
              : state.status === 'starting'
                ? '正在准备服务'
                : '';

  const instanceEntries = Object.entries(pool?.instances || {});
  const launchablePresets = presets.filter((item) => {
    const existing = pool?.instances?.[item.id];
    return !existing || (existing.status !== 'ready' && existing.status !== 'starting');
  });

  return (
    <>
      {(instanceEntries.length > 0 || presets.length > 1) && (
        <div className="s-instance-bar">
          <div className="s-instance-tabs">
            {instanceEntries.map(([id, st]) => {
              const stInfo = serviceStatus(st);
              const name = st.preset?.name || presets.find((p) => p.id === id)?.name || id;
              const port = st.preset?.port;
              const isActive = pool?.activeId === id;
              return (
                <div key={id} className={`s-preset ${isActive ? 'active' : ''}`}>
                  <button type="button" onClick={() => onSelectInstance?.(id)}>
                    <span className={`s-inst-dot ${stInfo.className}`} />
                    {name}
                    {port ? ` :${port}` : ''}
                  </button>
                  {(st.status === 'ready' || st.status === 'starting') && (
                    <button
                      type="button"
                      className="s-preset-remove"
                      title={t.common.stop}
                      aria-label={`${t.common.stop} ${name}`}
                      onClick={() => onStop(id)}
                    >
                      <UiIcon name="close" size={12} />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
          <div className="s-instance-actions">
            {onStartPreset && launchablePresets.length > 0 && (
              <select
                aria-label="并行启动其他预设"
                value=""
                onChange={(event) => {
                  const target = launchablePresets.find((p) => p.id === event.target.value);
                  if (target) onStartPreset(target);
                }}
              >
                <option value="">+ 并行启动其他预设…</option>
                {launchablePresets.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name} (:{item.port})
                  </option>
                ))}
              </select>
            )}
            {(pool?.runningCount || 0) > 1 && onStopAll && (
              <button type="button" className="danger" onClick={onStopAll}>
                <UiIcon name="stop" size={13} />
                全部停止 ({pool?.runningCount})
              </button>
            )}
          </div>
        </div>
      )}
      <section className={`s-card s-server ${status.className}`}>
        <div className="s-server-top">
          <div className="s-server-state">
            <span className="s-server-indicator" aria-hidden="true" />
            <div className="s-server-meta">
              <div className="s-server-meta-row">
                <strong className={status.className}>{status.label}</strong>
                <code className="s-endpoint-chip">{state.endpoint || `http://${preset.host}:${preset.port}`}</code>
              </div>
              <small>
                {phase ||
                  (state.status === 'ready'
                    ? 'llama.cpp 已就绪，可以开始使用'
                    : state.status === 'failed'
                      ? state.message || '服务启动失败'
                      : '服务当前未启动')}
                {(state.status === 'ready' || state.status === 'starting') &&
                  ` · 已运行 ${Math.floor(uptime / 60)}分${uptime % 60}秒`}
              </small>
            </div>
          </div>
          <div className="s-server-actions">
            {state.status === 'ready' && (
              <button type="button" className="s-webui s-icon-btn primary" title={t.common.openWebUI} aria-label={t.common.openWebUI} onClick={onOpenWebUI}>
                <UiIcon name="external" size={16} />
              </button>
            )}
            {(state.status === 'ready' || state.status === 'failed') && (
              <button type="button" className="s-icon-btn" title={t.common.restart} aria-label={t.common.restart} onClick={onRestart}>
                <UiIcon name="refresh" size={16} />
              </button>
            )}
            {state.status === 'ready' || state.status === 'starting' || Boolean(state.pid) ? (
              <button type="button" className="s-icon-btn danger" disabled={state.phase === 'stopping'} title={t.common.stop} aria-label={t.common.stop} onClick={() => onStop()}>
                <UiIcon name="stop" size={16} />
              </button>
            ) : (
              <button type="button" className="s-icon-btn primary" title={t.common.start} aria-label={t.common.start} onClick={onStart}>
                <UiIcon name="play" size={16} />
              </button>
            )}
          </div>
        </div>
        {state.status === 'ready' && (
          <div className="s-connect-bar">
            <span className="s-connect-label">{t.server.quickConnect}</span>
            <button className={copiedKey === 'api' ? 'is-copied' : ''} onClick={() => handleCopy('api', apiEndpoint, t.server.apiUrl)}><UiIcon name={copiedKey === 'api' ? 'check' : 'copy'} size={13} />{t.server.apiUrl}</button>
            <button className={copiedKey === 'curl' ? 'is-copied' : ''} onClick={() => handleCopy('curl', curl, 'cURL')}><UiIcon name={copiedKey === 'curl' ? 'check' : 'copy'} size={13} />cURL</button>
            <button className={copiedKey === 'py' ? 'is-copied' : ''} onClick={() => handleCopy('py', pythonSnippet, t.server.pythonSdk)}><UiIcon name={copiedKey === 'py' ? 'check' : 'copy'} size={13} />{t.server.pythonSdk}</button>
            <button className={copiedKey === 'json' ? 'is-copied' : ''} onClick={() => handleCopy('json', clientConfigSnippet, t.server.clientJson)}><UiIcon name={copiedKey === 'json' ? 'check' : 'copy'} size={13} />{t.server.clientJson}</button>
            <button className={copiedKey === 'cherry' ? 'is-copied' : ''} onClick={() => handleCopy('cherry', cherrySnippet, 'Cherry Studio / Open WebUI')}><UiIcon name={copiedKey === 'cherry' ? 'check' : 'copy'} size={13} />Cherry / OpenWebUI</button>
            <button className={copiedKey === 'continue' ? 'is-copied' : ''} onClick={() => handleCopy('continue', continueSnippet, 'Continue.dev YAML')}><UiIcon name={copiedKey === 'continue' ? 'check' : 'copy'} size={13} />Continue.dev</button>
            <button className={copiedKey === 'cline' ? 'is-copied' : ''} onClick={() => handleCopy('cline', clineSnippet, 'Cline / Roo Code')}><UiIcon name={copiedKey === 'cline' ? 'check' : 'copy'} size={13} />Cline</button>
            {state.command && <button className={copiedKey === 'cmd' ? 'is-copied' : ''} onClick={() => handleCopy('cmd', state.command!, t.server.launchCmd)}><UiIcon name={copiedKey === 'cmd' ? 'check' : 'copy'} size={13} />{t.server.launchCmd}</button>}
          </div>
        )}
      </section>

      {(stats || slots.length > 0 || liveSpeed.evalTps || liveSpeed.promptTps) && (
        <section className="s-telemetry-grid" aria-label="实时资源与速度监控">
          {stats && (
            <div className="s-card s-metric-card">
              <div className="s-metric-head">
                <span>系统内存</span>
                <strong>
                  {formatMB(stats.memoryUsedMB)} / {formatMB(stats.memoryTotalMB)}
                </strong>
              </div>
              <div className="s-progress-track">
                <div
                  className="s-progress-fill"
                  style={{ width: `${Math.min(100, Math.round((stats.memoryUsedMB / Math.max(1, stats.memoryTotalMB)) * 100))}%` }}
                />
              </div>
              {Boolean(stats.memoryMB) && <small>llama-server 进程占用 {formatMB(stats.memoryMB || 0)}</small>}
            </div>
          )}
          {stats &&
            (stats.gpus?.length
              ? stats.gpus
              : stats.gpuTotalMB
                ? [{ name: stats.gpuName || 'GPU 显存', usedMB: stats.gpuUsedMB || 0, totalMB: stats.gpuTotalMB }]
                : []
            ).map((gpu, idx) => (
              <div key={`${gpu.name}-${idx}`} className="s-card s-metric-card">
                <div className="s-metric-head">
                  <span title={gpu.name}>{stats.gpus && stats.gpus.length > 1 ? `GPU ${idx} · ${gpu.name}` : gpu.name}</span>
                  <strong>
                    {formatMB(gpu.usedMB)} / {formatMB(gpu.totalMB)}
                  </strong>
                </div>
                <div className="s-progress-track">
                  <div
                    className="s-progress-fill secondary"
                    style={{ width: `${Math.min(100, Math.round((gpu.usedMB / Math.max(1, gpu.totalMB)) * 100))}%` }}
                  />
                </div>
                <small>显存占用 {Math.round((gpu.usedMB / Math.max(1, gpu.totalMB)) * 100)}%</small>
              </div>
            ))}
          {slots.length > 0 && (
            <div className="s-card s-metric-card">
              <div className="s-metric-head">
                <span>并发槽位 / KV Cache</span>
                <strong>
                  {slots.filter((s) => s.isProcessing).length} / {slots.length} 活跃
                </strong>
              </div>
              <div className="s-slot-list">
                {slots.slice(0, 6).map((slot) => {
                  const pct = slot.nCtx > 0 ? Math.min(100, Math.round((slot.nPast / slot.nCtx) * 100)) : 0;
                  const tone = pct >= 88 ? 'hot' : pct >= 65 ? 'warm' : 'cool';
                  return (
                    <div key={slot.id} className="s-slot-row">
                      <div className="s-slot-meta">
                        <span className={`s-slot-tag ${slot.isProcessing ? 'busy' : ''}`}>
                          #{slot.id} {slot.isProcessing ? '推理中' : '空闲'}
                        </span>
                        <small>{slot.nPast.toLocaleString()} / {slot.nCtx ? slot.nCtx.toLocaleString() : '—'} ({pct}%)</small>
                      </div>
                      <div className="s-sidebar-hw-bar">
                        <i className={tone} style={{ width: `${Math.max(slot.isProcessing ? 4 : 0, pct)}%` }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
          {(liveSpeed.evalTps || liveSpeed.promptTps) && (
            <div className="s-card s-metric-card">
              <div className="s-metric-head">
                <span>API 推理吞吐</span>
                <strong>{liveSpeed.evalTps ? `${liveSpeed.evalTps.toFixed(1)} tok/s` : '—'}</strong>
              </div>
              {liveSpeed.history && liveSpeed.history.length > 1 && (() => {
                const vals = liveSpeed.history!;
                const max = Math.max(1, ...vals);
                const pts = vals
                  .map((v, i) => `${((i / (vals.length - 1)) * 100).toFixed(1)},${(26 - (v / max) * 22).toFixed(1)}`)
                  .join(' ');
                return (
                  <svg className="s-mini-spark" viewBox="0 0 100 28" preserveAspectRatio="none" aria-label="推理速度趋势">
                    <polyline fill="none" stroke="var(--accent)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" points={pts} />
                  </svg>
                );
              })()}
              <small>
                {liveSpeed.promptTps ? `Prompt ${liveSpeed.promptTps.toFixed(1)} tok/s` : '等待 Prompt 计时'}
                {liveSpeed.requests ? ` · 累计 ${liveSpeed.requests} 次请求 · 均值 ${liveSpeed.avgEvalTps ?? liveSpeed.evalTps} tok/s` : ''}
                {liveSpeed.totalEvalTokens ? ` · 生成 ${liveSpeed.totalEvalTokens.toLocaleString()} tok` : ''}
                {typeof liveSpeed.draftAcceptRate === 'number' ? ` · Draft 接受率 ${liveSpeed.draftAcceptRate}%` : ''}
              </small>
            </div>
          )}
        </section>
      )}

      {(state.status === 'failed' && diagnostic ? diagnostic : logStats.liveDiag) && (() => {
        const activeDiag = (state.status === 'failed' && diagnostic) || logStats.liveDiag!;
        return (
          <section className={`s-startup-diagnostic ${activeDiag.code}`}>
            <div className="s-diagnostic-icon"><UiIcon name="alert" size={16} /></div>
            <div>
              <b>{activeDiag.title}</b>
              <p>{activeDiag.detail}</p>
              <small>{activeDiag.action}</small>
            </div>
          </section>
        );
      })()}

      {apiTraffic.length > 0 && (
        <section className="s-card s-traffic-card">
          <div className="s-section-heading">
            <h2 className="s-section-title">
              <UiIcon name="activity" size={15} />
              API 请求观测 ({apiTraffic.length})
            </h2>
            <button type="button" className="s-inline-link" onClick={() => runtimeTraffic.clear()}>清空记录</button>
          </div>
          <div className="s-md-table-wrap">
            <table className="s-md-table">
              <thead>
                <tr>
                  <th>时间</th>
                  <th>接口</th>
                  <th>状态</th>
                  <th>Token / 吞吐</th>
                </tr>
              </thead>
              <tbody>
                {apiTraffic.slice(0, 10).map((item) => (
                  <tr key={item.id}>
                    <td>{new Date(item.at).toLocaleTimeString()}</td>
                    <td><code>{item.method} {item.path}</code></td>
                    <td><span className={`s-tag ${item.status < 400 ? 'fit-optimal' : 'danger'}`}>{item.status}</span></td>
                    <td>
                      {item.evalTps
                        ? `${item.promptTokens ? `P:${item.promptTokens} · ` : ''}G:${item.evalTokens || 0} · ${item.evalTps} tok/s`
                        : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <section className="s-console">
        <div className="s-console-head">
          <span className="s-section-title">
            <UiIcon name="terminal" size={15} />
            {t.server.runtimeLogs}
          </span>
          {(logStats.errors > 0 || logStats.warnings > 0) && (
            <span className="s-log-badges">
              {logStats.errors > 0 && (
                <button
                  type="button"
                  className={`s-tag danger ${logFilter === 'error' ? 'active' : ''}`}
                  title="仅看错误日志"
                  onClick={() => setLogFilter(logFilter === 'error' ? 'all' : 'error')}
                >
                  错误 {logStats.errors}
                </button>
              )}
              {logStats.warnings > 0 && (
                <button
                  type="button"
                  className={`s-tag fit-offload ${logFilter === 'warn' ? 'active' : ''}`}
                  title="仅看告警与错误日志"
                  onClick={() => setLogFilter(logFilter === 'warn' ? 'all' : 'warn')}
                >
                  告警 {logStats.warnings}
                </button>
              )}
            </span>
          )}
          <span className="s-log-filters">
            <input
              type="search"
              value={logKeyword}
              onChange={(event) => setLogKeyword(event.target.value)}
              placeholder={t.server.filterLogs}
              aria-label={t.server.filterLogs}
            />
            <select
              aria-label={t.server.allLevels}
              value={logFilter}
              onChange={(event) => setLogFilter(event.target.value as LogLevelFilter)}
            >
              <option value="all">{t.server.allLevels}</option>
              <option value="warn">{t.server.warnAndErr}</option>
              <option value="error">{t.server.errOnly}</option>
            </select>
          </span>
          <span className="s-log-actions">
            <button type="button" className="s-icon-btn-sm" title={t.server.openDir} aria-label={t.server.openDir} onClick={onOpenLogs}><UiIcon name="folder" size={14} /></button>
            <button type="button" className="s-icon-btn-sm" title={t.server.clearScreen} aria-label={t.server.clearScreen} onClick={onClearLogs}><UiIcon name="close" size={14} /></button>
            <button type="button" className="s-icon-btn-sm" title={t.server.clearDisk} aria-label={t.server.clearDisk} onClick={onClearDiskLogs}><UiIcon name="trash" size={14} /></button>
          </span>
        </div>
        <RuntimeLogs fallback={state.message} filter={logFilter} keyword={logKeyword} />
      </section>
    </>
  );
}
