import { useEffect, useState, useSyncExternalStore } from 'react';
import type { Model, Preset, ServerState, SystemStats } from './types';
import UiIcon from './UiIcon';
import RuntimeLogs, { type LogLevelFilter } from './RuntimeLogs';
import { serviceStatus } from './runtime-status';
import { runtimeSpeed } from './runtime-log-store';

const formatMB = (mb: number) => (mb >= 1024 ? `${(mb / 1024).toFixed(1)} GB` : `${mb} MB`);

export default function ServerView({
  state,
  preset,
  models,
  apiEndpoint,
  onStart,
  onStop,
  onRestart,
  onOpenWebUI,
  onCopy,
  onClearLogs,
  onOpenLogs,
  onClearDiskLogs,
}: {
  state: ServerState;
  preset: Preset;
  models: Model[];
  apiEndpoint: string;
  onStart: () => void;
  onStop: () => void;
  onRestart: () => void;
  onOpenWebUI: () => void;
  onCopy: (text: string, label: string) => void;
  onClearLogs: () => void;
  onOpenLogs: () => void;
  onClearDiskLogs: () => void;
}) {
  const model =
    models.find((item) => item.path === preset.modelPath)?.name.replace(/\.gguf$/i, '') ||
    preset.modelPath?.split(/[\\/]/).pop()?.replace(/\.gguf$/i, '') ||
    'your-model';
  const status = serviceStatus(state);
  const curl = `curl.exe ${apiEndpoint}/chat/completions ^\n  -H "Content-Type: application/json"${preset.apiKey ? ' ^\n  -H "Authorization: Bearer <API_KEY>"' : ''} ^\n  -d "{\\"model\\":\\"${model}\\",\\"messages\\":[{\\"role\\":\\"user\\",\\"content\\":\\"Hello\\"}]}"`;
  const pythonSnippet = `from openai import OpenAI\n\nclient = OpenAI(base_url="${apiEndpoint}", api_key="${preset.apiKey ? '<API_KEY>' : 'no-key'}")\nresp = client.chat.completions.create(\n    model="${model}",\n    messages=[{"role": "user", "content": "Hello"}]\n)\nprint(resp.choices[0].message.content)`;
  const clientConfigSnippet = JSON.stringify({ provider: 'openai-compatible', baseUrl: apiEndpoint, apiKey: preset.apiKey ? '<API_KEY>' : 'no-key', model }, null, 2);
  const diagnostic = state.diagnostic;
  const [now, setNow] = useState(Date.now());
  const [stats, setStats] = useState<SystemStats | null>(null);
  const [logFilter, setLogFilter] = useState<LogLevelFilter>('all');
  const [logKeyword, setLogKeyword] = useState('');
  const liveSpeed = useSyncExternalStore(runtimeSpeed.subscribe, runtimeSpeed.getSnapshot);

  useEffect(() => {
    if (state.status !== 'ready' && state.status !== 'starting') return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [state.status]);

  useEffect(() => {
    if (state.status !== 'ready' && state.status !== 'starting') {
      setStats(null);
      return;
    }
    if (typeof window.llama?.serverStats !== 'function') return;
    let active = true;
    const poll = async () => {
      try {
        const next = await window.llama.serverStats();
        if (active) setStats(next);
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

  return (
    <>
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
              <button className="s-webui primary" onClick={onOpenWebUI}>
                <UiIcon name="external" size={14} />
                打开 WebUI
              </button>
            )}
            {(state.status === 'ready' || state.status === 'failed') && (
              <button onClick={onRestart}>
                <UiIcon name="refresh" size={14} />
                重启
              </button>
            )}
            {state.status === 'ready' || state.status === 'starting' || Boolean(state.pid) ? (
              <button className="danger" disabled={state.phase === 'stopping'} onClick={onStop}>
                <UiIcon name="stop" size={14} />
                停止服务
              </button>
            ) : (
              <button className="primary" onClick={onStart}>
                <UiIcon name="play" size={14} />
                启动服务
              </button>
            )}
          </div>
        </div>
        {state.status === 'ready' && (
          <div className="s-connect-bar">
            <span className="s-connect-label">快捷接入</span>
            <button onClick={() => onCopy(apiEndpoint, 'OpenAI API 地址')}><UiIcon name="copy" size={13} />API 地址</button>
            <button onClick={() => onCopy(curl, 'cURL 示例')}><UiIcon name="copy" size={13} />cURL</button>
            <button onClick={() => onCopy(pythonSnippet, 'Python SDK 示例')}><UiIcon name="copy" size={13} />Python SDK</button>
            <button onClick={() => onCopy(clientConfigSnippet, '客户端接入配置 JSON')}><UiIcon name="copy" size={13} />客户端 JSON</button>
            {state.command && <button onClick={() => onCopy(state.command!, '启动命令')}><UiIcon name="copy" size={13} />启动命令</button>}
          </div>
        )}
      </section>

      {(stats || liveSpeed.evalTps || liveSpeed.promptTps) && (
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
          {stats && Boolean(stats.gpuTotalMB) && (
            <div className="s-card s-metric-card">
              <div className="s-metric-head">
                <span title={stats.gpuName}>{stats.gpuName || 'GPU 显存'}</span>
                <strong>
                  {formatMB(stats.gpuUsedMB || 0)} / {formatMB(stats.gpuTotalMB || 0)}
                </strong>
              </div>
              <div className="s-progress-track">
                <div
                  className="s-progress-fill secondary"
                  style={{ width: `${Math.min(100, Math.round(((stats.gpuUsedMB || 0) / Math.max(1, stats.gpuTotalMB || 1)) * 100))}%` }}
                />
              </div>
              <small>显存占用 {Math.round(((stats.gpuUsedMB || 0) / Math.max(1, stats.gpuTotalMB || 1)) * 100)}%</small>
            </div>
          )}
          {(liveSpeed.evalTps || liveSpeed.promptTps) && (
            <div className="s-card s-metric-card">
              <div className="s-metric-head">
                <span>最近推理速度</span>
                <strong>{liveSpeed.evalTps ? `${liveSpeed.evalTps.toFixed(1)} tok/s` : '—'}</strong>
              </div>
              <small>
                {liveSpeed.promptTps ? `Prompt 处理 ${liveSpeed.promptTps.toFixed(1)} tok/s` : '等待 Prompt 计时'}
              </small>
            </div>
          )}
        </section>
      )}

      {state.status === 'failed' && diagnostic && (
        <section className={`s-startup-diagnostic ${diagnostic.code}`}>
          <div className="s-diagnostic-icon"><UiIcon name="alert" size={16} /></div>
          <div>
            <b>{diagnostic.title}</b>
            <p>{diagnostic.detail}</p>
            <small>{diagnostic.action}</small>
          </div>
        </section>
      )}

      <section className="s-console">
        <div className="s-console-head">
          <span className="s-section-title">
            <UiIcon name="terminal" size={15} />
            运行日志
          </span>
          <span className="s-log-filters">
            <input
              type="search"
              value={logKeyword}
              onChange={(event) => setLogKeyword(event.target.value)}
              placeholder="过滤日志关键词"
              aria-label="过滤日志关键词"
            />
            <select
              aria-label="日志级别筛选"
              value={logFilter}
              onChange={(event) => setLogFilter(event.target.value as LogLevelFilter)}
            >
              <option value="all">全部级别</option>
              <option value="warn">警告与错误</option>
              <option value="error">仅错误</option>
            </select>
          </span>
          <span className="s-log-actions">
            <button onClick={onOpenLogs}><UiIcon name="folder" size={13} />目录</button>
            <button onClick={onClearLogs}>清屏</button>
            <button onClick={onClearDiskLogs}><UiIcon name="trash" size={13} />清理磁盘</button>
          </span>
        </div>
        <RuntimeLogs fallback={state.message} filter={logFilter} keyword={logKeyword} />
      </section>
    </>
  );
}
