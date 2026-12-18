import { useEffect, useRef, useState } from 'react';
import type { Model, Preset, ServerState } from './types';
import UiIcon from './UiIcon';
import { toastStore } from './toast-store';

type ChatMessage = {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  imageUrl?: string;
  reasoning?: string;
  error?: string;
  metrics?: { ttftMs: number; elapsedMs: number; completionTokens: number; tps: number };
};

type BenchmarkSummary = {
  rounds: number;
  avgTtftMs: number;
  avgTps: number;
  totalElapsedSec: number;
};

const benchmarkPrompts = [
  '用两句话简述大语言模型中 KV Cache 的作用。',
  '写出快速排序的 TypeScript 核心函数（无需额外解释）。',
  '列出 3 条降低本地 LLM 显存占用的有效方法。',
];

export default function PlaygroundView({
  state,
  preset,
  models,
  onGoLaunch,
  onStart,
}: {
  state: ServerState;
  preset: Preset;
  models: Model[];
  onGoLaunch: () => void;
  onStart: () => void;
}) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [systemPrompt, setSystemPrompt] = useState('');
  const [temperature, setTemperature] = useState(() => preset.temperature ?? 0.7);
  const [maxTokens, setMaxTokens] = useState(512);
  const [input, setInput] = useState('');
  const [attachedImage, setAttachedImage] = useState('');
  const [streamingId, setStreamingId] = useState('');
  const [benchmarking, setBenchmarking] = useState(false);
  const [benchmarkResult, setBenchmarkResult] = useState<BenchmarkSummary | null>(null);
  const activeIdRef = useRef('');
  const pendingResolveRef = useRef<((metrics: ChatMessage['metrics'] | null) => void) | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const modelName =
    models.find((item) => item.path === preset.modelPath)?.name.replace(/\.gguf$/i, '') ||
    preset.modelPath?.split(/[\\/]/).pop()?.replace(/\.gguf$/i, '') ||
    'local-model';

  useEffect(() => {
    setTemperature(preset.temperature ?? 0.7);
  }, [preset.temperature]);

  useEffect(() => {
    if (typeof window.llama?.onChatEvent !== 'function') return;
    return window.llama.onChatEvent((event) => {
      if (event.id !== activeIdRef.current) return;
      if (event.type === 'delta') {
        setMessages((prev) =>
          prev.map((msg) =>
            msg.id === event.id
              ? {
                  ...msg,
                  content: msg.content + (event.content || ''),
                  reasoning: (msg.reasoning || '') + (event.reasoning || ''),
                }
              : msg,
          ),
        );
      } else if (event.type === 'done') {
        const metrics = {
          ttftMs: event.ttftMs || 0,
          elapsedMs: event.elapsedMs || 0,
          completionTokens: event.completionTokens || 0,
          tps: event.tps || 0,
        };
        activeIdRef.current = '';
        setStreamingId('');
        setMessages((prev) => prev.map((msg) => (msg.id === event.id ? { ...msg, metrics } : msg)));
        pendingResolveRef.current?.(metrics);
        pendingResolveRef.current = null;
      } else if (event.type === 'error') {
        activeIdRef.current = '';
        setStreamingId('');
        setMessages((prev) =>
          prev.map((msg) => (msg.id === event.id ? { ...msg, error: event.message || '请求失败' } : msg)),
        );
        pendingResolveRef.current?.(null);
        pendingResolveRef.current = null;
      }
    });
  }, []);

  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages]);

  const attachFile = (file: File | null | undefined) => {
    if (!file || !file.type.startsWith('image/')) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') setAttachedImage(reader.result);
    };
    reader.readAsDataURL(file);
  };

  const runTurn = async (text: string, imageUrl: string, baseHistory: ChatMessage[]) => {
    if (state.status !== 'ready' || typeof window.llama?.chatStart !== 'function') return null;
    const userMsg: ChatMessage = { id: crypto.randomUUID(), role: 'user', content: text, ...(imageUrl ? { imageUrl } : {}) };
    const assistantId = crypto.randomUUID();
    const assistantMsg: ChatMessage = { id: assistantId, role: 'assistant', content: '' };
    const nextHistory = [...baseHistory, userMsg];
    setMessages([...nextHistory, assistantMsg]);
    activeIdRef.current = assistantId;
    setStreamingId(assistantId);

    const payloadMessages: { role: 'system' | 'user' | 'assistant'; content: string | ({ type: 'text'; text: string } | { type: 'image_url'; image_url: { url: string } })[] }[] = [];
    if (systemPrompt.trim()) payloadMessages.push({ role: 'system', content: systemPrompt.trim() });
    for (const item of nextHistory) {
      if (item.imageUrl) {
        payloadMessages.push({
          role: item.role,
          content: [
            ...(item.content.trim() ? [{ type: 'text' as const, text: item.content }] : []),
            { type: 'image_url' as const, image_url: { url: item.imageUrl } },
          ],
        });
      } else if (item.content.trim()) {
        payloadMessages.push({ role: item.role, content: item.content });
      }
    }

    return new Promise<ChatMessage['metrics'] | null>(async (resolve) => {
      pendingResolveRef.current = resolve;
      try {
        await window.llama.chatStart!({
          id: assistantId,
          model: modelName,
          messages: payloadMessages,
          temperature,
          maxTokens: maxTokens > 0 ? maxTokens : undefined,
        });
      } catch (error) {
        activeIdRef.current = '';
        setStreamingId('');
        pendingResolveRef.current = null;
        setMessages((prev) =>
          prev.map((msg) => (msg.id === assistantId ? { ...msg, error: String(error) } : msg)),
        );
        resolve(null);
      }
    });
  };

  const send = async () => {
    const text = input.trim();
    if ((!text && !attachedImage) || streamingId || benchmarking) return;
    const img = attachedImage;
    setInput('');
    setAttachedImage('');
    await runTurn(text || '请描述这张图片的内容。', img, messages);
  };

  const runBenchmark = async () => {
    if (streamingId || benchmarking || state.status !== 'ready') return;
    setBenchmarking(true);
    setBenchmarkResult(null);
    setMessages([]);
    const results: NonNullable<ChatMessage['metrics']>[] = [];
    let history: ChatMessage[] = [];
    for (const prompt of benchmarkPrompts) {
      const metrics = await runTurn(prompt, '', history);
      if (!metrics) break;
      results.push(metrics);
      history = [];
    }
    if (results.length) {
      const avgTtftMs = Math.round(results.reduce((s, r) => s + r.ttftMs, 0) / results.length);
      const avgTps = Number((results.reduce((s, r) => s + r.tps, 0) / results.length).toFixed(1));
      const totalElapsedSec = Number((results.reduce((s, r) => s + r.elapsedMs, 0) / 1000).toFixed(2));
      setBenchmarkResult({ rounds: results.length, avgTtftMs, avgTps, totalElapsedSec });
    }
    setBenchmarking(false);
  };

  const abort = async () => {
    if (!streamingId) return;
    activeIdRef.current = '';
    setStreamingId('');
    setBenchmarking(false);
    pendingResolveRef.current?.(null);
    pendingResolveRef.current = null;
    await window.llama?.chatAbort?.();
  };

  const clear = async () => {
    if (streamingId) await abort();
    setMessages([]);
    setBenchmarkResult(null);
  };

  const copyReply = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toastStore.push('回复内容已复制。', 'success');
    } catch {
      toastStore.push('复制失败，请检查系统剪贴板权限。', 'error');
    }
  };

  if (state.status !== 'ready') {
    return (
      <section className="s-card s-chat-offline">
        <div className="s-chat-offline-icon"><UiIcon name="message" size={24} /></div>
        <h2>服务尚未就绪</h2>
        <p>内置测试台直连本机 OpenAI 兼容接口（无需打开浏览器），支持流式对话、视觉图片测试以及 3 轮速度基准测速。</p>
        <div className="s-settings-buttons">
          <button className="primary" onClick={onStart}>
            <UiIcon name="play" size={14} />
            立即启动服务
          </button>
          <button onClick={onGoLaunch}>前往启动配置</button>
        </div>
      </section>
    );
  }

  return (
    <section className="s-card s-chat-shell">
      <div className="s-chat-top">
        <div>
          <strong className="s-section-title">
            <UiIcon name="message" size={15} />
            {preset.launchMode === 'router' ? 'Router 多模型服务' : modelName}
          </strong>
          <small>本机流式测试 · {state.endpoint}</small>
        </div>
        <div className="s-chat-controls">
          <input
            type="text"
            value={systemPrompt}
            onChange={(event) => setSystemPrompt(event.target.value)}
            placeholder="可选：System Prompt"
            aria-label="系统提示词"
          />
          <label className="s-chat-param" title="采样温度">
            <span>Temp</span>
            <input
              type="number"
              step="0.1"
              min="0"
              max="2"
              value={temperature}
              onChange={(event) => {
                const v = Number(event.target.value);
                if (Number.isFinite(v)) setTemperature(v);
              }}
            />
          </label>
          <label className="s-chat-param" title="最大生成 Token">
            <span>Max</span>
            <input
              type="number"
              step="64"
              min="0"
              value={maxTokens}
              onChange={(event) => {
                const v = Number(event.target.value);
                if (Number.isFinite(v)) setMaxTokens(v);
              }}
            />
          </label>
          <button type="button" disabled={Boolean(streamingId) || benchmarking} onClick={() => void runBenchmark()}>
            <UiIcon name="activity" size={14} />
            {benchmarking ? '测速中…' : '3 轮测速'}
          </button>
          <button type="button" onClick={() => void clear()} disabled={!messages.length && !streamingId}>
            清空
          </button>
        </div>
      </div>

      {benchmarkResult && (
        <div className="s-bench-summary" role="status">
          <UiIcon name="sparkles" size={15} />
          <span>
            完成 {benchmarkResult.rounds} 轮测速：平均首字延迟 <strong>{benchmarkResult.avgTtftMs} ms</strong> · 平均生成速度{' '}
            <strong>{benchmarkResult.avgTps} tok/s</strong> · 总耗时 {benchmarkResult.totalElapsedSec}s
          </span>
        </div>
      )}

      <div className="s-chat-messages" ref={listRef}>
        {!messages.length && (
          <div className="s-chat-empty">
            <p>输入提示词或直接 Ctrl+V 粘贴图片（需绑定 mmproj）测试本机模型效果与速度。</p>
            <div className="s-template-bar">
              {[
                '用三句话介绍 llama.cpp 的核心优势。',
                '写一个 TypeScript 防抖函数并给出简单用法。',
                '解释什么是 GGUF 量化中的 Q4_K_M。',
              ].map((sample) => (
                <button key={sample} type="button" className="s-template-chip" onClick={() => setInput(sample)}>
                  {sample}
                </button>
              ))}
            </div>
          </div>
        )}
        {messages.map((msg) => (
          <article key={msg.id} className={`s-chat-msg ${msg.role}`}>
            <div className="s-chat-role-row">
              <span className="s-chat-role">{msg.role === 'user' ? '你' : modelName}</span>
              {msg.role === 'assistant' && msg.content && (
                <button type="button" className="s-chat-copy" title="复制回复" onClick={() => void copyReply(msg.content)}>
                  <UiIcon name="copy" size={12} />
                </button>
              )}
            </div>
            {msg.imageUrl && <img className="s-chat-image" src={msg.imageUrl} alt="已附加图片" />}
            {msg.reasoning && (
              <details className="s-chat-reasoning">
                <summary>思考过程</summary>
                <pre>{msg.reasoning}</pre>
              </details>
            )}
            <div className="s-chat-body">{msg.content || (streamingId === msg.id ? '生成中…' : '')}</div>
            {msg.error && <p className="s-command-error">{msg.error}</p>}
            {msg.metrics && (
              <div className="s-chat-metrics">
                <span>TTFT {msg.metrics.ttftMs} ms</span>
                <span>速度 {msg.metrics.tps} tok/s</span>
                <span>共 {msg.metrics.completionTokens} 块 · {(msg.metrics.elapsedMs / 1000).toFixed(2)}s</span>
              </div>
            )}
          </article>
        ))}
      </div>

      {attachedImage && (
        <div className="s-chat-attachment">
          <img src={attachedImage} alt="待发送图片预览" />
          <button type="button" className="s-close" aria-label="移除图片" onClick={() => setAttachedImage('')}>
            <UiIcon name="close" size={14} />
          </button>
        </div>
      )}

      <div className="s-chat-composer">
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          hidden
          onChange={(event) => {
            attachFile(event.target.files?.[0]);
            event.target.value = '';
          }}
        />
        <button
          type="button"
          title="附加图片（多模态视觉测试）"
          aria-label="附加图片"
          disabled={Boolean(streamingId)}
          onClick={() => fileInputRef.current?.click()}
        >
          <UiIcon name="plus" size={15} />
          图片
        </button>
        <textarea
          rows={2}
          value={input}
          onChange={(event) => setInput(event.target.value)}
          onPaste={(event) => {
            const imgFile = [...event.clipboardData.files].find((file) => file.type.startsWith('image/'));
            if (imgFile) attachFile(imgFile);
          }}
          placeholder="输入消息或粘贴图片…（Enter 发送，Shift+Enter 换行）"
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.shiftKey) {
              event.preventDefault();
              void send();
            }
          }}
        />
        {streamingId ? (
          <button type="button" className="danger" onClick={() => void abort()}>
            <UiIcon name="stop" size={14} />
            停止
          </button>
        ) : (
          <button type="button" className="primary" disabled={!input.trim() && !attachedImage} onClick={() => void send()}>
            <UiIcon name="send" size={14} />
            发送
          </button>
        )}
      </div>
    </section>
  );
}
