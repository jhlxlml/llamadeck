import { useEffect, useRef, useState } from 'react';
import type { Model, Preset, ServerState } from './types';
import UiIcon from './UiIcon';

type ChatMessage = {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  reasoning?: string;
  error?: string;
  metrics?: { ttftMs: number; elapsedMs: number; completionTokens: number; tps: number };
};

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
  const [input, setInput] = useState('');
  const [streamingId, setStreamingId] = useState('');
  const activeIdRef = useRef('');
  const listRef = useRef<HTMLDivElement>(null);

  const modelName =
    models.find((item) => item.path === preset.modelPath)?.name.replace(/\.gguf$/i, '') ||
    preset.modelPath?.split(/[\\/]/).pop()?.replace(/\.gguf$/i, '') ||
    'local-model';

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
        activeIdRef.current = '';
        setStreamingId('');
        setMessages((prev) =>
          prev.map((msg) =>
            msg.id === event.id
              ? {
                  ...msg,
                  metrics: {
                    ttftMs: event.ttftMs || 0,
                    elapsedMs: event.elapsedMs || 0,
                    completionTokens: event.completionTokens || 0,
                    tps: event.tps || 0,
                  },
                }
              : msg,
          ),
        );
      } else if (event.type === 'error') {
        activeIdRef.current = '';
        setStreamingId('');
        setMessages((prev) =>
          prev.map((msg) =>
            msg.id === event.id ? { ...msg, error: event.message || '请求失败' } : msg,
          ),
        );
      }
    });
  }, []);

  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages]);

  const send = async () => {
    const text = input.trim();
    if (!text || streamingId || state.status !== 'ready' || typeof window.llama?.chatStart !== 'function') return;
    const userMsg: ChatMessage = { id: crypto.randomUUID(), role: 'user', content: text };
    const assistantId = crypto.randomUUID();
    const assistantMsg: ChatMessage = { id: assistantId, role: 'assistant', content: '' };
    const history = [...messages, userMsg];
    setMessages([...history, assistantMsg]);
    setInput('');
    activeIdRef.current = assistantId;
    setStreamingId(assistantId);

    const payloadMessages: { role: 'system' | 'user' | 'assistant'; content: string }[] = [];
    if (systemPrompt.trim()) payloadMessages.push({ role: 'system', content: systemPrompt.trim() });
    for (const item of history) {
      if (item.content.trim()) payloadMessages.push({ role: item.role, content: item.content });
    }

    try {
      await window.llama.chatStart({
        id: assistantId,
        model: modelName,
        messages: payloadMessages,
        temperature: preset.temperature,
      });
    } catch (error) {
      activeIdRef.current = '';
      setStreamingId('');
      setMessages((prev) =>
        prev.map((msg) => (msg.id === assistantId ? { ...msg, error: String(error) } : msg)),
      );
    }
  };

  const abort = async () => {
    if (!streamingId) return;
    activeIdRef.current = '';
    setStreamingId('');
    await window.llama?.chatAbort?.();
  };

  const clear = async () => {
    if (streamingId) await abort();
    setMessages([]);
  };

  if (state.status !== 'ready') {
    return (
      <section className="s-card s-chat-offline">
        <div className="s-chat-offline-icon"><UiIcon name="message" size={24} /></div>
        <h2>服务尚未就绪</h2>
        <p>内置测试台直连本机 OpenAI 兼容接口（无需打开浏览器），并实时统计首字延迟（TTFT）与生成速度（tok/s）。</p>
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
            {modelName}
          </strong>
          <small>本机流式测试 · {state.endpoint}</small>
        </div>
        <div className="s-chat-controls">
          <input
            type="text"
            value={systemPrompt}
            onChange={(event) => setSystemPrompt(event.target.value)}
            placeholder="可选：System Prompt（系统提示词）"
            aria-label="系统提示词"
          />
          <button type="button" onClick={() => void clear()} disabled={!messages.length && !streamingId}>
            清空对话
          </button>
        </div>
      </div>

      <div className="s-chat-messages" ref={listRef}>
        {!messages.length && (
          <div className="s-chat-empty">
            <p>输入任意提示词即可测试本机模型的流式响应、思考过程与生成速度。</p>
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
            <div className="s-chat-role">{msg.role === 'user' ? '你' : modelName}</div>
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

      <div className="s-chat-composer">
        <textarea
          rows={2}
          value={input}
          onChange={(event) => setInput(event.target.value)}
          placeholder="输入消息…（Enter 发送，Shift+Enter 换行）"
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
          <button type="button" className="primary" disabled={!input.trim()} onClick={() => void send()}>
            <UiIcon name="send" size={14} />
            发送
          </button>
        )}
      </div>
    </section>
  );
}
