import { useEffect, useRef, useState } from 'react';
import type { BenchmarkRecord, InstancePoolSnapshot, Model, Preset, ServerState } from './types';
import UiIcon from './UiIcon';
import MarkdownView from './MarkdownView';
import BenchmarkHistoryPanel from './components/BenchmarkHistoryPanel';
import PromptLibraryModal, { loadCustomPrompts, saveCustomPrompts, type CustomPrompt } from './components/PromptLibraryModal';
import { toastStore } from './toast-store';
import { useI18n } from './i18n-context';

type ChatMessage = {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  imageUrl?: string;
  reasoning?: string;
  toolCallsText?: string;
  error?: string;
  metrics?: { ttftMs: number; elapsedMs: number; completionTokens: number; tps: number };
};

const defaultJsonSchema = JSON.stringify(
  {
    type: 'object',
    properties: {
      summary: { type: 'string' },
      keywords: { type: 'array', items: { type: 'string' } },
      confidence: { type: 'number' },
    },
    required: ['summary', 'keywords'],
  },
  null,
  2,
);

const defaultToolsJson = JSON.stringify(
  [
    {
      type: 'function',
      function: {
        name: 'get_weather',
        description: '查询指定城市的实时天气',
        parameters: {
          type: 'object',
          properties: { city: { type: 'string', description: '城市名' } },
          required: ['city'],
        },
      },
    },
  ],
  null,
  2,
);

type ChatSession = {
  id: string;
  title: string;
  updatedAt: number;
  model: string;
  systemPrompt: string;
  messages: ChatMessage[];
};

const CHAT_SESSIONS_KEY = 'llamadeck-chat-sessions-v1';

function loadSessions(): ChatSession[] {
  try {
    const raw = localStorage.getItem(CHAT_SESSIONS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((s) => s && typeof s.id === 'string' && Array.isArray(s.messages)) : [];
  } catch {
    return [];
  }
}

function saveSessions(sessions: ChatSession[]) {
  try {
    const sanitized = sessions.slice(0, 20).map((s) => ({
      ...s,
      messages: s.messages.slice(-40).map((m) => ({
        ...m,
        imageUrl: m.imageUrl && m.imageUrl.length > 120000 ? undefined : m.imageUrl,
      })),
    }));
    localStorage.setItem(CHAT_SESSIONS_KEY, JSON.stringify(sanitized));
  } catch {
    // ignore storage quota errors
  }
}

type BenchmarkSummary = {
  rounds: number;
  avgTtftMs: number;
  avgTps: number;
  totalElapsedSec: number;
};

const builtInPrompts = [
  { label: '通用助手', value: '你是一个准确、简洁、有条理的本地 AI 助手。' },
  { label: '代码专家', value: '你是资深软件工程师，请直接给出高质量代码、边界条件与简明解释。' },
  { label: '中英互译', value: '你是专业翻译，请将中文译为地道英文，或将英文译为流畅中文，只输出译文。' },
  { label: '精简回答', value: '请用最精炼的要点直接回答，避免冗余客套。' },
];

const benchmarkPrompts = [
  '用两句话简述大语言模型中 KV Cache 的作用。',
  '写出快速排序的 TypeScript 核心函数（无需额外解释）。',
  '列出 3 条降低本地 LLM 显存占用的有效方法。',
];

export default function PlaygroundView({
  state,
  pool,
  preset,
  models,
  onGoLaunch,
  onStart,
}: {
  state: ServerState;
  pool?: InstancePoolSnapshot;
  preset: Preset;
  models: Model[];
  onGoLaunch: () => void;
  onStart: () => void;
}) {
  const { t } = useI18n();
  const [viewMode, setViewMode] = useState<'chat' | 'arena'>('chat');
  const [arenaPrompt, setArenaPrompt] = useState('');
  const [arenaRunning, setArenaRunning] = useState(false);
  const [arenaTargetA, setArenaTargetA] = useState('');
  const [arenaTargetB, setArenaTargetB] = useState('');
  const [arenaTempA, setArenaTempA] = useState(0.3);
  const [arenaTempB, setArenaTempB] = useState(0.8);
  const [arenaResA, setArenaResA] = useState<{ id: string; content: string; error?: string; metrics?: ChatMessage['metrics'] }>({ id: '', content: '' });
  const [arenaResB, setArenaResB] = useState<{ id: string; content: string; error?: string; metrics?: ChatMessage['metrics'] }>({ id: '', content: '' });
  const arenaIdsRef = useRef<{ a: string; b: string }>({ a: '', b: '' });
  const arenaDoneRef = useRef<Set<string>>(new Set());
  const [sessions, setSessions] = useState<ChatSession[]>(() => loadSessions());
  const [sessionId, setSessionId] = useState<string>(() => {
    const existing = loadSessions();
    return existing[0]?.id || crypto.randomUUID();
  });
  const [messages, setMessages] = useState<ChatMessage[]>(() => loadSessions()[0]?.messages || []);
  const [systemPrompt, setSystemPrompt] = useState(() => loadSessions()[0]?.systemPrompt || '');
  const [temperature, setTemperature] = useState(() => preset.temperature ?? 0.7);
  const [maxTokens, setMaxTokens] = useState(512);
  const [input, setInput] = useState('');
  const [attachedImage, setAttachedImage] = useState('');
  const [streamingId, setStreamingId] = useState('');
  const [benchmarking, setBenchmarking] = useState(false);
  const [benchmarkResult, setBenchmarkResult] = useState<BenchmarkSummary | null>(null);
  const [benchmarkHistory, setBenchmarkHistory] = useState<BenchmarkRecord[]>([]);
  const [showHistory, setShowHistory] = useState(false);
  const [devPanelOpen, setDevPanelOpen] = useState(false);
  const [customPrompts, setCustomPrompts] = useState<CustomPrompt[]>(() => loadCustomPrompts());
  const [promptLibOpen, setPromptLibOpen] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [thinkingMode, setThinkingMode] = useState<'auto' | 'on' | 'off'>('auto');
  const [jsonMode, setJsonMode] = useState(false);
  const [jsonSchemaText, setJsonSchemaText] = useState(defaultJsonSchema);
  const [toolsMode, setToolsMode] = useState(false);
  const [toolsText, setToolsText] = useState(defaultToolsJson);
  const [serverModels, setServerModels] = useState<string[]>([]);
  const [selectedServerModel, setSelectedServerModel] = useState('');
  const activeIdRef = useRef('');
  const pendingResolveRef = useRef<((metrics: ChatMessage['metrics'] | null) => void) | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const defaultModelName =
    models.find((item) => item.path === preset.modelPath)?.name.replace(/\.gguf$/i, '') ||
    preset.modelPath?.split(/[\\/]/).pop()?.replace(/\.gguf$/i, '') ||
    'local-model';
  const modelName = selectedServerModel || defaultModelName;
  const arenaOptions = (() => {
    const opts: { key: string; label: string; instanceId?: string; model: string }[] = [];
    const readyInstances = Object.entries(pool?.instances || {}).filter(([, st]) => st.status === 'ready');
    if (readyInstances.length > 1) {
      for (const [id, st] of readyInstances) {
        const m = st.preset?.modelPath?.split(/[\\/]/).pop()?.replace(/\.gguf$/i, '') || st.preset?.name || id;
        opts.push({ key: `inst:${id}`, label: `${st.preset?.name || id} (:${st.preset?.port || ''})`, instanceId: id, model: m });
      }
    }
    if (serverModels.length > 0) {
      for (const m of serverModels) {
        opts.push({ key: `model:${m}`, label: m, model: m });
      }
    }
    if (!opts.length) {
      opts.push({ key: `model:${modelName}`, label: modelName, model: modelName });
    }
    return opts;
  })();

  useEffect(() => {
    if (!arenaOptions.length) return;
    if (!arenaTargetA || !arenaOptions.some((o) => o.key === arenaTargetA)) {
      setArenaTargetA(arenaOptions[0].key);
    }
    if (!arenaTargetB || !arenaOptions.some((o) => o.key === arenaTargetB)) {
      setArenaTargetB((arenaOptions[1] || arenaOptions[0]).key);
    }
  }, [arenaOptions.map((o) => o.key).join('|')]);

  useEffect(() => {
    window.llama?.listBenchmarks?.().then(setBenchmarkHistory).catch(() => {});
  }, []);

  useEffect(() => {
    if (state.status !== 'ready' || typeof window.llama?.listServerModels !== 'function') {
      setServerModels([]);
      setSelectedServerModel('');
      return;
    }
    let active = true;
    window.llama
      .listServerModels()
      .then((list) => {
        if (!active) return;
        setServerModels(list);
        if (list.length && (!selectedServerModel || !list.includes(selectedServerModel))) {
          setSelectedServerModel(list[0]);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [state.status, state.endpoint]);

  useEffect(() => {
    setTemperature(preset.temperature ?? 0.7);
  }, [preset.temperature]);

  useEffect(() => {
    if (typeof window.llama?.onChatEvent !== 'function') return;
    return window.llama.onChatEvent((event) => {
      if (event.id === arenaIdsRef.current.a || event.id === arenaIdsRef.current.b) {
        const setter = event.id === arenaIdsRef.current.a ? setArenaResA : setArenaResB;
        if (event.type === 'delta') {
          setter((prev) => ({ ...prev, content: prev.content + (event.content || '') }));
        } else if (event.type === 'done') {
          const metrics = {
            ttftMs: event.ttftMs || 0,
            elapsedMs: event.elapsedMs || 0,
            completionTokens: event.completionTokens || 0,
            tps: event.tps || 0,
          };
          setter((prev) => ({ ...prev, metrics }));
          arenaDoneRef.current.add(event.id);
          if (arenaDoneRef.current.size >= 2) setArenaRunning(false);
        } else if (event.type === 'error') {
          setter((prev) => ({ ...prev, error: event.message || '请求失败' }));
          arenaDoneRef.current.add(event.id);
          if (arenaDoneRef.current.size >= 2) setArenaRunning(false);
        }
        return;
      }
      if (event.id !== activeIdRef.current) return;
      if (event.type === 'delta') {
        const tcChunk = event.toolCalls?.length ? JSON.stringify(event.toolCalls) : '';
        setMessages((prev) =>
          prev.map((msg) =>
            msg.id === event.id
              ? {
                  ...msg,
                  content: msg.content + (event.content || ''),
                  reasoning: (msg.reasoning || '') + (event.reasoning || ''),
                  toolCallsText: tcChunk ? `${msg.toolCallsText ? `${msg.toolCallsText}\n` : ''}${tcChunk}` : msg.toolCallsText,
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

  useEffect(() => {
    if (!messages.length) return;
    const firstUser = messages.find((m) => m.role === 'user')?.content?.trim() || '新对话';
    const title = firstUser.slice(0, 24) + (firstUser.length > 24 ? '…' : '');
    setSessions((prev) => {
      const updated: ChatSession = {
        id: sessionId,
        title,
        updatedAt: Date.now(),
        model: modelName,
        systemPrompt,
        messages,
      };
      const next = [updated, ...prev.filter((s) => s.id !== sessionId)].slice(0, 20);
      saveSessions(next);
      return next;
    });
  }, [messages, systemPrompt, sessionId, modelName]);

  const startNewSession = async () => {
    if (streamingId) await abort();
    setSessionId(crypto.randomUUID());
    setMessages([]);
    setBenchmarkResult(null);
  };

  const switchSession = async (target: ChatSession) => {
    if (target.id === sessionId) return;
    if (streamingId) await abort();
    setSessionId(target.id);
    setMessages(target.messages);
    setSystemPrompt(target.systemPrompt || '');
    setBenchmarkResult(null);
  };

  const deleteSession = async (id: string) => {
    const next = sessions.filter((s) => s.id !== id);
    setSessions(next);
    saveSessions(next);
    if (id === sessionId) {
      if (streamingId) await abort();
      if (next[0]) {
        setSessionId(next[0].id);
        setMessages(next[0].messages);
        setSystemPrompt(next[0].systemPrompt || '');
      } else {
        setSessionId(crypto.randomUUID());
        setMessages([]);
      }
    }
  };

  const exportMarkdown = async () => {
    if (!messages.length) return;
    const lines = [`# ${modelName} 对话记录`, ''];
    if (systemPrompt.trim()) lines.push(`> System: ${systemPrompt.trim()}`, '');
    for (const m of messages) {
      lines.push(`## ${m.role === 'user' ? 'User' : modelName}`, '', m.content, '');
      if (m.metrics) {
        lines.push(`*TTFT: ${m.metrics.ttftMs} ms · ${m.metrics.tps} tok/s · ${(m.metrics.elapsedMs / 1000).toFixed(2)}s*`, '');
      }
    }
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      toastStore.push('已复制完整 Markdown 对话记录。', 'success');
    } catch {
      toastStore.push('复制失败，请检查剪贴板权限。', 'error');
    }
  };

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

    let responseFormat: Record<string, unknown> | undefined;
    let tools: Record<string, unknown>[] | undefined;
    if (jsonMode) {
      try {
        const schema = JSON.parse(jsonSchemaText);
        responseFormat = { type: 'json_object', schema };
      } catch {
        toastStore.push('JSON Schema 格式无效，已忽略结构化约束。', 'error');
      }
    }
    if (toolsMode) {
      try {
        const parsed = JSON.parse(toolsText);
        if (Array.isArray(parsed)) tools = parsed;
      } catch {
        toastStore.push('Tools JSON 格式无效，已忽略工具定义。', 'error');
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
          responseFormat,
          tools,
          ...(thinkingMode !== 'auto' ? { enableThinking: thinkingMode === 'on' } : {}),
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
      const summary = { rounds: results.length, avgTtftMs, avgTps, totalElapsedSec };
      setBenchmarkResult(summary);
      if (typeof window.llama?.saveBenchmark === 'function') {
        const record: BenchmarkRecord = {
          id: crypto.randomUUID(),
          createdAt: new Date().toISOString(),
          model: modelName,
          rounds: summary.rounds,
          avgTtftMs: summary.avgTtftMs,
          avgTps: summary.avgTps,
          totalElapsedSec: summary.totalElapsedSec,
          contextSize: preset.contextSize,
          gpuLayers: preset.gpuLayers,
        };
        try {
          setBenchmarkHistory(await window.llama.saveBenchmark(record));
        } catch {}
      }
    }
    setBenchmarking(false);
  };

  const abort = async () => {
    if (!streamingId && !arenaRunning) return;
    activeIdRef.current = '';
    setStreamingId('');
    setBenchmarking(false);
    setArenaRunning(false);
    arenaIdsRef.current = { a: '', b: '' };
    pendingResolveRef.current?.(null);
    pendingResolveRef.current = null;
    await window.llama?.chatAbort?.();
  };

  const runArena = async () => {
    const prompt = arenaPrompt.trim();
    if (!prompt || arenaRunning || state.status !== 'ready' || typeof window.llama?.chatStart !== 'function') return;
    const optA = arenaOptions.find((o) => o.key === arenaTargetA) || arenaOptions[0];
    const optB = arenaOptions.find((o) => o.key === arenaTargetB) || arenaOptions[0];
    const idA = crypto.randomUUID();
    const idB = crypto.randomUUID();
    arenaIdsRef.current = { a: idA, b: idB };
    arenaDoneRef.current = new Set();
    setArenaRunning(true);
    setArenaResA({ id: idA, content: '' });
    setArenaResB({ id: idB, content: '' });
    const baseMsgs = [
      ...(systemPrompt.trim() ? [{ role: 'system' as const, content: systemPrompt.trim() }] : []),
      { role: 'user' as const, content: prompt },
    ];
    try {
      await Promise.all([
        window.llama.chatStart({ id: idA, instanceId: optA.instanceId, model: optA.model, messages: baseMsgs, temperature: arenaTempA, maxTokens: maxTokens > 0 ? maxTokens : undefined }),
        window.llama.chatStart({ id: idB, instanceId: optB.instanceId, model: optB.model, messages: baseMsgs, temperature: arenaTempB, maxTokens: maxTokens > 0 ? maxTokens : undefined }),
      ]);
    } catch (err) {
      setArenaRunning(false);
      toastStore.push(`并排对比启动失败：${String(err)}`, 'error');
    }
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

  const regenerateAt = async (assistantIndex: number) => {
    if (streamingId || benchmarking) return;
    let userIdx = assistantIndex - 1;
    while (userIdx >= 0 && messages[userIdx].role !== 'user') userIdx -= 1;
    if (userIdx < 0) return;
    const targetUser = messages[userIdx];
    const baseHistory = messages.slice(0, userIdx);
    await runTurn(targetUser.content, targetUser.imageUrl || '', baseHistory);
  };

  const reusePrompt = (msg: ChatMessage) => {
    if (streamingId || benchmarking) return;
    setInput(msg.content);
    if (msg.imageUrl) setAttachedImage(msg.imageUrl);
  };

  if (state.status !== 'ready') {
    return (
      <section className="s-card s-chat-offline">
        <div className="s-chat-offline-icon"><UiIcon name="message" size={24} /></div>
        <h2>{t.chat.offlineTitle}</h2>
        <p>{t.chat.offlineDesc}</p>
        <div className="s-settings-buttons">
          <button className="primary" onClick={onStart}>
            <UiIcon name="play" size={14} />
            {t.chat.startNow}
          </button>
          <button onClick={onGoLaunch}>{t.chat.goLaunch}</button>
        </div>
      </section>
    );
  }

  const downloadTextFile = (filename: string, content: string, mime: string) => {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const exportChatFile = (format: 'md' | 'json') => {
    if (!messages.length) return;
    const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
    if (format === 'json') {
      const payload = { exportedAt: new Date().toISOString(), model: modelName, systemPrompt, messages };
      downloadTextFile(`llamadeck-chat-${stamp}.json`, JSON.stringify(payload, null, 2), 'application/json;charset=utf-8');
      toastStore.push('已导出 JSON 对话文件。', 'success');
      return;
    }
    const md = [
      `# ${modelName}`,
      systemPrompt.trim() ? `> System: ${systemPrompt.trim()}\n` : '',
      ...messages.map((m) => `## ${m.role === 'user' ? 'User' : 'Assistant'}\n\n${m.content}`),
    ]
      .filter(Boolean)
      .join('\n\n');
    downloadTextFile(`llamadeck-chat-${stamp}.md`, md, 'text/markdown;charset=utf-8');
    toastStore.push('已导出 Markdown 对话文件。', 'success');
  };

  return (
    <section
      className={`s-card s-chat-shell ${dragOver ? 'is-dragover' : ''}`}
      onDragOver={(e) => {
        if ([...e.dataTransfer.types].includes('Files')) {
          e.preventDefault();
          setDragOver(true);
        }
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragOver(false);
        const imgFile = [...e.dataTransfer.files].find((f) => f.type.startsWith('image/'));
        if (imgFile) attachFile(imgFile);
      }}
    >
      <div className="s-chat-top">
        <div className="s-chat-title-wrap">
          <strong className="s-section-title">
            <UiIcon name="message" size={15} />
            {serverModels.length > 1 ? (
              <select
                className="s-router-model-select"
                aria-label="选择当前测试模型"
                value={selectedServerModel}
                onChange={(event) => setSelectedServerModel(event.target.value)}
              >
                {serverModels.map((id) => (
                  <option key={id} value={id}>{id}</option>
                ))}
              </select>
            ) : (
              modelName
            )}
          </strong>
          <small>本机流式测试 · {state.endpoint}</small>
        </div>
        <div className="s-chat-top-actions">
          <div className="s-mode-switch" role="tablist" aria-label="测试台模式">
            <button type="button" role="tab" aria-selected={viewMode === 'chat'} className={viewMode === 'chat' ? 'active' : ''} onClick={() => setViewMode('chat')}>
              {t.chat.modeChat}
            </button>
            <button type="button" role="tab" aria-selected={viewMode === 'arena'} className={viewMode === 'arena' ? 'active' : ''} onClick={() => setViewMode('arena')}>
              {t.chat.modeArena}
            </button>
          </div>
          {viewMode === 'chat' && (
            <>
              <button type="button" className={devPanelOpen || jsonMode || toolsMode ? 'primary' : ''} onClick={() => setDevPanelOpen((p) => !p)} title="JSON Schema / Tool Calling">
                <UiIcon name="wrench" size={13} />
                {t.chat.jsonTools}
              </button>
              <button type="button" disabled={Boolean(streamingId) || benchmarking} onClick={() => void runBenchmark()}>
                <UiIcon name="activity" size={14} />
                {benchmarking ? t.chat.benching : t.chat.bench3}
              </button>
              {benchmarkHistory.length > 0 && (
                <button type="button" onClick={() => setShowHistory((prev) => !prev)}>
                  {t.chat.compare} ({benchmarkHistory.length})
                </button>
              )}
              <button type="button" className="s-icon-btn-sm" title={t.chat.clearChat} aria-label={t.chat.clearChat} onClick={() => void clear()} disabled={!messages.length && !streamingId}>
                <UiIcon name="trash" size={14} />
              </button>
            </>
          )}
        </div>
      </div>

      <div className="s-chat-controls">
        <select
          className="s-prompt-select"
          aria-label="System Prompt 模板"
          value=""
          onChange={(event) => {
            if (event.target.value) setSystemPrompt(event.target.value);
          }}
        >
          <option value="">模板…</option>
          {builtInPrompts.map((tpl) => (
            <option key={tpl.label} value={tpl.value}>{tpl.label}</option>
          ))}
          {customPrompts.length > 0 && (
            <optgroup label="自定义提示词库">
              {customPrompts.map((tpl) => (
                <option key={tpl.id} value={tpl.value}>{tpl.label}</option>
              ))}
            </optgroup>
          )}
        </select>
        <button
          type="button"
          className="s-icon-btn-sm"
          title="管理系统提示词库"
          aria-label="管理系统提示词库"
          onClick={() => setPromptLibOpen(true)}
        >
          <UiIcon name="sparkles" size={14} />
        </button>
        <input
          type="text"
          value={systemPrompt}
          onChange={(event) => setSystemPrompt(event.target.value)}
          placeholder={t.chat.sysPromptPlaceholder}
          aria-label={t.chat.sysPromptPlaceholder}
        />
        {viewMode === 'chat' && (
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
        )}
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
        {viewMode === 'chat' && (
          <div className="s-mode-switch" role="tablist" aria-label="思考模式" title="控制 Qwen3 / DeepSeek 等推理模型的思考开关">
            {(
              [
                ['auto', '默认'],
                ['on', '思考'],
                ['off', '直答'],
              ] as const
            ).map(([mode, label]) => (
              <button
                key={mode}
                type="button"
                role="tab"
                aria-selected={thinkingMode === mode}
                className={thinkingMode === mode ? 'active' : ''}
                onClick={() => setThinkingMode(mode)}
              >
                {label}
              </button>
            ))}
          </div>
        )}
      </div>

      {viewMode === 'arena' ? (
        <div className="s-arena">
          <div className="s-arena-grid">
            {[
              { label: '模型 A', target: arenaTargetA, setTarget: setArenaTargetA, temp: arenaTempA, setTemp: setArenaTempA, res: arenaResA, other: arenaResB },
              { label: '模型 B', target: arenaTargetB, setTarget: setArenaTargetB, temp: arenaTempB, setTemp: setArenaTempB, res: arenaResB, other: arenaResA },
            ].map((pane) => {
              const faster = pane.res.metrics && pane.other.metrics && pane.res.metrics.tps > pane.other.metrics.tps;
              return (
                <div key={pane.label} className={`s-arena-col ${faster ? 'winner' : ''}`}>
                  <div className="s-arena-col-head">
                    <strong>{pane.label}</strong>
                    <select value={pane.target} onChange={(e) => pane.setTarget(e.target.value)} aria-label={pane.label}>
                      {arenaOptions.map((opt) => (
                        <option key={opt.key} value={opt.key}>{opt.label}</option>
                      ))}
                    </select>
                    <label className="s-chat-param" title="温度">
                      <span>T</span>
                      <input type="number" step="0.1" min="0" max="2" value={pane.temp} onChange={(e) => { const v = Number(e.target.value); if (Number.isFinite(v)) pane.setTemp(v); }} />
                    </label>
                  </div>
                  <div className="s-arena-body">
                    {pane.res.content ? <MarkdownView text={pane.res.content} /> : <span className="s-arena-placeholder">{arenaRunning ? '生成中…' : '输入下方提示词开始并行对比'}</span>}
                    {pane.res.error && <p className="s-command-error">{pane.res.error}</p>}
                  </div>
                  {pane.res.metrics && (
                    <div className="s-chat-metrics">
                      <span className={`s-metric-pill ${pane.res.metrics.ttftMs < 400 ? 'cool' : pane.res.metrics.ttftMs < 1500 ? 'warm' : 'hot'}`}>
                        TTFT {pane.res.metrics.ttftMs} ms
                      </span>
                      <span className="s-metric-pill accent">{pane.res.metrics.tps} tok/s</span>
                      {faster && <span className="s-metric-pill cool">更快</span>}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          <div className="s-chat-composer">
            <textarea
              rows={2}
              value={arenaPrompt}
              onChange={(e) => setArenaPrompt(e.target.value)}
              placeholder="输入同一条 Prompt 同时发给模型 A 与模型 B 对比效果与速度（Enter 发送）"
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void runArena();
                }
              }}
            />
            {arenaRunning ? (
              <button type="button" className="s-icon-btn danger" title={t.common.stop} aria-label={t.common.stop} onClick={() => void abort()}>
                <UiIcon name="stop" size={16} />
              </button>
            ) : (
              <button type="button" className="s-icon-btn primary" title="并行发送对比" aria-label="并行发送对比" disabled={!arenaPrompt.trim()} onClick={() => void runArena()}>
                <UiIcon name="send" size={16} />
              </button>
            )}
          </div>
        </div>
      ) : (
      <>
      <div className="s-chat-sessions">
        <button type="button" className="s-icon-btn-sm" title={t.chat.newSession} aria-label={t.chat.newSession} onClick={() => void startNewSession()}>
          <UiIcon name="plus" size={14} />
        </button>
        <div className="s-chat-session-list">
          {sessions.map((s) => (
            <div key={s.id} className={`s-preset ${s.id === sessionId ? 'active' : ''}`}>
              <button type="button" title={`${s.title} (${s.model})`} onClick={() => void switchSession(s)}>
                <span className="s-preset-name">{s.title}</span>
              </button>
              <button
                type="button"
                className="s-preset-remove"
                title={t.common.remove}
                aria-label={`${t.common.remove} ${s.title}`}
                onClick={() => void deleteSession(s.id)}
              >
                <UiIcon name="close" size={12} />
              </button>
            </div>
          ))}
          {!sessions.length && <span className="s-chat-session-empty">{t.chat.sessionEmpty}</span>}
        </div>
        {messages.length > 0 && (
          <div className="s-settings-buttons">
            <button type="button" className="s-icon-btn-sm" title={t.chat.exportMd} aria-label={t.chat.exportMd} onClick={() => void exportMarkdown()}>
              <UiIcon name="copy" size={13} />
            </button>
            <button type="button" className="s-icon-btn-sm" title="下载 Markdown 文件" aria-label="下载 Markdown 文件" onClick={() => exportChatFile('md')}>
              <UiIcon name="download" size={13} />
            </button>
            <button type="button" className="s-icon-btn-sm" title="下载 JSON 文件" aria-label="下载 JSON 文件" onClick={() => exportChatFile('json')}>
              <UiIcon name="file" size={13} />
            </button>
          </div>
        )}
      </div>

      {devPanelOpen && (
        <div className="s-bench-history">
          <div className="s-bench-history-head">
            <strong>开发者调试（结构化输出 & Tool Calling）</strong>
            <div className="s-dev-switches">
              <label className="s-param-switch s-gpu-switch">
                <input type="checkbox" checked={jsonMode} onChange={(e) => setJsonMode(e.target.checked)} />
                <span aria-hidden="true" />
                <em>JSON Schema</em>
              </label>
              <label className="s-param-switch s-gpu-switch">
                <input type="checkbox" checked={toolsMode} onChange={(e) => setToolsMode(e.target.checked)} />
                <span aria-hidden="true" />
                <em>Tools</em>
              </label>
            </div>
          </div>
          <div className="s-grid-2">
            <label className="s-field">
              <span className="s-field-label"><span>JSON Schema (`response_format`)</span></span>
              <textarea rows={4} value={jsonSchemaText} disabled={!jsonMode} onChange={(e) => setJsonSchemaText(e.target.value)} />
            </label>
            <label className="s-field">
              <span className="s-field-label"><span>Tools 定义 (`tools[]`)</span></span>
              <textarea rows={4} value={toolsText} disabled={!toolsMode} onChange={(e) => setToolsText(e.target.value)} />
            </label>
          </div>
        </div>
      )}

      {showHistory && benchmarkHistory.length > 0 && (
        <BenchmarkHistoryPanel
          history={benchmarkHistory}
          onClear={async () => {
            await window.llama?.clearBenchmarks?.();
            setBenchmarkHistory([]);
            setShowHistory(false);
          }}
        />
      )}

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
            <div className="s-welcome-hero">
              <div className="s-chat-offline-icon"><UiIcon name="sparkles" size={22} /></div>
              <strong>{modelName}</strong>
              <p>输入提示词、拖拽或 Ctrl+V 粘贴图片测试本机推理速度与质量</p>
            </div>
            <div className="s-welcome-grid">
              {[
                { icon: 'terminal' as const, title: '代码生成', prompt: '写一个 TypeScript 防抖函数，附带取消与立即执行选项及简明用法。' },
                { icon: 'cpu' as const, title: '原理解析', prompt: '用三句话对比 GGUF 量化中的 Q4_K_M 与 Q8_0，并给出显存选型建议。' },
                { icon: 'zap' as const, title: '加速推理', prompt: '简述 llama.cpp 中 DFlash 推测解码与 Flash Attention 如何协同提升吞吐。' },
                { icon: 'message' as const, title: '中英润色', prompt: '请将以下中文润色为地道、简洁的英文技术文档风格：本应用支持全离线本地大模型运行与显存智能分层。' },
              ].map((card) => (
                <button key={card.title} type="button" className="s-welcome-card" onClick={() => setInput(card.prompt)}>
                  <span className="s-welcome-card-head"><UiIcon name={card.icon} size={14} /><strong>{card.title}</strong></span>
                  <small>{card.prompt}</small>
                </button>
              ))}
            </div>
          </div>
        )}
        {messages.map((msg, msgIndex) => (
          <article key={msg.id} className={`s-chat-msg ${msg.role}`}>
            <div className="s-chat-role-row">
              <span className="s-chat-role">{msg.role === 'user' ? t.chat.you : modelName}</span>
              <div className="s-chat-msg-actions">
                {msg.role === 'user' && !streamingId && !benchmarking && (
                  <button type="button" className="s-chat-copy" title="回填到输入框重新编辑" aria-label="重新编辑" onClick={() => reusePrompt(msg)}>
                    <UiIcon name="copy" size={12} />
                  </button>
                )}
                {msg.role === 'assistant' && !streamingId && !benchmarking && (
                  <button type="button" className="s-chat-copy" title="用当前参数重新生成" aria-label="重新生成" onClick={() => void regenerateAt(msgIndex)}>
                    <UiIcon name="refresh" size={12} />
                  </button>
                )}
                {msg.role === 'assistant' && msg.content && (
                  <button type="button" className="s-chat-copy" title="复制回复" aria-label="复制回复" onClick={() => void copyReply(msg.content)}>
                    <UiIcon name="copy" size={12} />
                  </button>
                )}
              </div>
            </div>
            {msg.imageUrl && <img className="s-chat-image" src={msg.imageUrl} alt="已附加图片" />}
            {msg.reasoning && (
              <details className="s-chat-reasoning">
                <summary>思考过程</summary>
                <pre>{msg.reasoning}</pre>
              </details>
            )}
            <div className="s-chat-body">
              {msg.role === 'assistant' && msg.content ? (
                <MarkdownView text={msg.content} />
              ) : (
                msg.content || (streamingId === msg.id ? '生成中…' : '')
              )}
            </div>
            {msg.toolCallsText && (
              <details className="s-chat-reasoning" open>
                <summary>Tool Calls</summary>
                <pre>{msg.toolCallsText}</pre>
              </details>
            )}
            {msg.error && <p className="s-command-error">{msg.error}</p>}
            {msg.metrics && (
              <div className="s-chat-metrics">
                <span className={`s-metric-pill ${msg.metrics.ttftMs < 400 ? 'cool' : msg.metrics.ttftMs < 1500 ? 'warm' : 'hot'}`}>
                  TTFT {msg.metrics.ttftMs} ms
                </span>
                <span className="s-metric-pill accent">{msg.metrics.tps} tok/s</span>
                <span className="s-metric-pill">{msg.metrics.completionTokens} 块 · {(msg.metrics.elapsedMs / 1000).toFixed(2)}s</span>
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
          className="s-icon-btn"
          title={t.chat.attachImage}
          aria-label={t.chat.attachImage}
          disabled={Boolean(streamingId)}
          onClick={() => fileInputRef.current?.click()}
        >
          <UiIcon name="plus" size={16} />
        </button>
        <textarea
          rows={2}
          value={input}
          onChange={(event) => setInput(event.target.value)}
          onPaste={(event) => {
            const imgFile = [...event.clipboardData.files].find((file) => file.type.startsWith('image/'));
            if (imgFile) attachFile(imgFile);
          }}
          placeholder={t.chat.inputPlaceholder}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.shiftKey) {
              event.preventDefault();
              void send();
            }
          }}
        />
        {streamingId ? (
          <button type="button" className="s-icon-btn danger" title={t.common.stop} aria-label={t.common.stop} onClick={() => void abort()}>
            <UiIcon name="stop" size={16} />
          </button>
        ) : (
          <button type="button" className="s-icon-btn primary" title={t.chat.send} aria-label={t.chat.send} disabled={!input.trim() && !attachedImage} onClick={() => void send()}>
            <UiIcon name="send" size={16} />
          </button>
        )}
      </div>
      </>
      )}
      <PromptLibraryModal
        open={promptLibOpen}
        prompts={customPrompts}
        currentSystemPrompt={systemPrompt}
        onSaveList={(next) => {
          setCustomPrompts(next);
          saveCustomPrompts(next);
        }}
        onApply={(value) => setSystemPrompt(value)}
        onClose={() => setPromptLibOpen(false)}
      />
    </section>
  );
}
