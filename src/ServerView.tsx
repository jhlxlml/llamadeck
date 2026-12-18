import { useEffect, useState } from 'react';
import type { Model, Preset, ServerState } from './types';
import UiIcon from './UiIcon';
import RuntimeLogs from './RuntimeLogs';
import { serviceStatus } from './runtime-status';

export default function ServerView({ state, preset, models, apiEndpoint, onStart, onStop, onRestart, onOpenWebUI, onCopy, onClearLogs, onOpenLogs, onClearDiskLogs }: { state: ServerState; preset: Preset; models: Model[]; apiEndpoint: string; onStart: () => void; onStop: () => void; onRestart: () => void; onOpenWebUI: () => void; onCopy: (text: string, label: string) => void; onClearLogs: () => void; onOpenLogs: () => void; onClearDiskLogs: () => void }) {
  const model = models.find((item) => item.path === preset.modelPath)?.name.replace(/\.gguf$/i, '') || preset.modelPath?.split(/[\\/]/).pop()?.replace(/\.gguf$/i, '') || 'your-model';
  const status = serviceStatus(state);
  const curl = `curl.exe ${apiEndpoint}/chat/completions ^\n  -H "Content-Type: application/json"${preset.apiKey ? ' ^\n  -H "Authorization: Bearer <API_KEY>"' : ''} ^\n  -d "{\\"model\\":\\"${model}\\",\\"messages\\":[{\\"role\\":\\"user\\",\\"content\\":\\"Hello\\"}]}"`;
  const diagnostic = state.diagnostic;
  const [now, setNow] = useState(Date.now());
  useEffect(() => { if (state.status !== 'ready' && state.status !== 'starting') return; const timer = window.setInterval(() => setNow(Date.now()), 1000); return () => window.clearInterval(timer); }, [state.status]);
  const uptime = state.startedAt ? Math.max(0, Math.floor((now - state.startedAt) / 1000)) : 0;
  const phase = state.phase === 'stopping' ? '正在停止服务' : state.health?.status === 'degraded' ? state.health.message : state.phase === 'loading-model' ? '正在加载模型' : state.phase === 'initializing-gpu' ? '正在初始化 GPU' : state.phase === 'ready' ? '服务健康，可正常使用' : state.status === 'starting' ? '正在准备服务' : '';


  return <><section className={`s-card s-server ${status.className}`}><div className="s-server-state"><i/><div><span>服务状态</span><strong className={status.className}>{status.label}</strong><small>{phase || (state.status === 'ready' ? 'llama.cpp 已就绪，可以开始使用' : state.status === 'failed' ? (state.message || '服务启动失败') : '服务当前未启动')}{(state.status === 'ready' || state.status === 'starting') && ` · 已运行 ${Math.floor(uptime / 60)}分${uptime % 60}秒`}</small><code>{state.endpoint || `http://${preset.host}:${preset.port}`}</code></div></div><div className="s-server-actions">{state.status === 'ready' && <><button className="s-webui primary" onClick={onOpenWebUI}>打开 llama.cpp WebUI ↗</button><button onClick={() => onCopy(apiEndpoint, 'OpenAI API 地址')}>复制 API 地址</button><button onClick={() => onCopy(curl, 'cURL 示例')}>复制 cURL</button>{state.command && <button onClick={() => onCopy(state.command!, '启动命令')}>复制启动命令</button>}</>}{(state.status === 'ready' || state.status === 'failed') && <button onClick={onRestart}>重启服务</button>}{state.status === 'ready' || state.status === 'starting' || Boolean(state.pid) ? <button className="danger" disabled={state.phase === 'stopping'} onClick={onStop}>停止服务</button> : <button className="primary" onClick={onStart}>启动服务</button>}</div></section>{state.status === 'failed' && diagnostic && <section className={`s-startup-diagnostic ${diagnostic.code}`}><div className="s-diagnostic-icon">!</div><div><b>{diagnostic.title}</b><p>{diagnostic.detail}</p><small>{diagnostic.action}</small></div></section>}<section className="s-console"><div><span className="s-section-title"><UiIcon name="terminal" />运行日志</span><span className="s-log-actions"><button onClick={onOpenLogs}>打开目录</button><button onClick={onClearLogs}>清空显示</button><button onClick={onClearDiskLogs}>清理磁盘</button></span></div><RuntimeLogs fallback={state.message} /></section></>;
}
