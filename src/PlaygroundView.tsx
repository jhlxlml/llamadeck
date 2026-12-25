import { useEffect, useMemo, useRef, useState } from 'react';
import type { BenchmarkRecord, HardwareSnapshot, InstancePoolSnapshot, Model, Preset, ServerState } from './types';
import UiIcon from './UiIcon';
import MarkdownView from './MarkdownView';
import BenchmarkHistoryPanel from './components/BenchmarkHistoryPanel';
import PromptLibraryModal, { loadCustomPrompts, saveCustomPrompts, type CustomPrompt } from './components/PromptLibraryModal';
import HotPromptsModal from './components/HotPromptsModal';
import { evaluateConcurrencyLimit } from './auto-tune';
import { estimateTokens, retrieveRelevantChunks } from './utils/doc-rag';
import {
  appendEvalHistory,
  EVAL_CASES,
  loadCustomEvalCases,
  loadEvalHistory,
  saveCustomEvalCases,
  toEvalCase,
  type CustomEvalCase,
  type EvalCaseResult,
  type EvalSuiteReport,
} from './utils/eval-suite';
import EvalSuiteModal from './components/EvalSuiteModal';
import PlaygroundArena from './components/PlaygroundArena';
import EmbedRerankPanel from './components/EmbedRerankPanel';
import { toastStore } from './toast-store';
import { useI18n } from './i18n-context';

type ChatMessage = {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  imageUrl?: string;
  docLabel?: string;
  docContext?: string;
  reasoning?: string;
  reasoningMs?: number;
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
  concurrency?: number;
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
  hardware = null,
  onGoLaunch,
  onStart,
  onSelectInstance,
}: {
  state: ServerState;
  pool?: InstancePoolSnapshot;
  preset: Preset;
  models: Model[];
  hardware?: HardwareSnapshot | null;
  onGoLaunch: () => void;
  onStart: () => void;
  onSelectInstance?: (id: string) => void;
}) {
  const { t } = useI18n();
  const [viewMode, setViewMode] = useState<'chat' | 'arena' | 'embed'>('chat');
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
  const [initialBoot] = useState(() => {
    const loadedSessions = loadSessions();
    let prefs: { temperature?: number; topP?: number; maxTokens?: number; thinkingMode?: 'auto' | 'on' | 'off' } = {};
    try { prefs = JSON.parse(localStorage.getItem('llamadeck_playground_prefs_v1') || '{}'); } catch {}
    return { loadedSessions, prefs };
  });
  const [sessions, setSessions] = useState<ChatSession[]>(initialBoot.loadedSessions);
  const [sessionId, setSessionId] = useState<string>(() => initialBoot.loadedSessions[0]?.id || crypto.randomUUID());
  const [messages, setMessages] = useState<ChatMessage[]>(() => initialBoot.loadedSessions[0]?.messages || []);
  const [systemPrompt, setSystemPrompt] = useState(() => initialBoot.loadedSessions[0]?.systemPrompt || '');
  const [temperature, setTemperature] = useState(() => typeof initialBoot.prefs.temperature === 'number' ? initialBoot.prefs.temperature : (preset.temperature ?? 0.7));
  const [topP, setTopP] = useState(() => typeof initialBoot.prefs.topP === 'number' ? initialBoot.prefs.topP : 0.95);
  const [maxTokens, setMaxTokens] = useState(() => typeof initialBoot.prefs.maxTokens === 'number' && initialBoot.prefs.maxTokens >= 0 ? initialBoot.prefs.maxTokens : 32768);
  const [evalRunning, setEvalRunning] = useState(false);
  const [evalReport, setEvalReport] = useState<EvalSuiteReport | null>(null);
  const [selectedEvalId, setSelectedEvalId] = useState<string>('');
  const [evalModalOpen, setEvalModalOpen] = useState(false);
  const [evalModalTab, setEvalModalTab] = useState<'cases' | 'history'>('cases');
  const [offlineReview, setOfflineReview] = useState(false);
  const [sessionQuery, setSessionQuery] = useState('');
  const [renamingSessionId, setRenamingSessionId] = useState('');
  const [renameDraft, setRenameDraft] = useState('');
  const [customEvalCases, setCustomEvalCases] = useState<CustomEvalCase[]>(() => loadCustomEvalCases());
  const [evalHistory, setEvalHistory] = useState<EvalSuiteReport[]>(() => loadEvalHistory());
  const [input, setInput] = useState('');
  const [attachedImage, setAttachedImage] = useState('');
  const [attachedDoc, setAttachedDoc] = useState<{ name: string; content: string; tokens: number } | null>(null);
  const [benchConcurrency, setBenchConcurrency] = useState<1 | 2 | 4>(1);
  const [streamingId, setStreamingId] = useState('');
  const [benchmarking, setBenchmarking] = useState(false);
  const [benchmarkResult, setBenchmarkResult] = useState<BenchmarkSummary | null>(null);
  const [benchmarkHistory, setBenchmarkHistory] = useState<BenchmarkRecord[]>([]);
  const [showHistory, setShowHistory] = useState(false);
  const [devPanelOpen, setDevPanelOpen] = useState(false);
  const [customPrompts, setCustomPrompts] = useState<CustomPrompt[]>(() => loadCustomPrompts());
  const [promptLibOpen, setPromptLibOpen] = useState(false);
  const [hotPromptsOpen, setHotPromptsOpen] = useState(false);
  const [inspectorOpen, setInspectorOpen] = useState<boolean>(() => {
    const saved = localStorage.getItem('llamadesk-chat-inspector');
    if (saved === '0') return false;
    if (saved === '1') return true;
    return typeof window !== 'undefined' ? window.innerWidth >= 1160 : true;
  });
  const toggleInspector = () => {
    setInspectorOpen((prev) => {
      const next = !prev;
      localStorage.setItem('llamadesk-chat-inspector', next ? '1' : '0');
      return next;
    });
  };
  const [dragOver, setDragOver] = useState(false);
  const [thinkingMode, setThinkingMode] = useState<'auto' | 'on' | 'off'>(() =>
    initialBoot.prefs.thinkingMode === 'on' || initialBoot.prefs.thinkingMode === 'off' ? initialBoot.prefs.thinkingMode : 'auto',
  );

  useEffect(() => {
    try {
      localStorage.setItem('llamadeck_playground_prefs_v1', JSON.stringify({ temperature, topP, maxTokens, thinkingMode }));
    } catch {}
  }, [temperature, topP, maxTokens, thinkingMode]);
  const [jsonMode, setJsonMode] = useState(false);
  const [jsonSchemaText, setJsonSchemaText] = useState(defaultJsonSchema);
  const [toolsMode, setToolsMode] = useState(false);
  const [toolsText, setToolsText] = useState(defaultToolsJson);
  const [serverModels, setServerModels] = useState<string[]>([]);
  const [selectedServerModel, setSelectedServerModel] = useState('');
  const activeIdRef = useRef('');
  const activeTextRef = useRef('');
  const [editingMsgId, setEditingMsgId] = useState('');
  const [editingDraft, setEditingDraft] = useState('');
  const reasoningStartRef = useRef<Record<string, number>>({});
  const reasoningElapsedRef = useRef<Record<string, number>>({});
  const deltaBufRef = useRef<{ id: string; content: string; reasoning: string; toolCalls: string[] } | null>(null);
  const deltaRafRef = useRef(0);
  const benchBatchRef = useRef<{ ids: Set<string>; done: Map<string, NonNullable<ChatMessage['metrics']>>; resolve: () => void } | null>(null);
  const pendingResolveRef = useRef<((metrics: ChatMessage['metrics'] | null) => void) | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const docInputRef = useRef<HTMLInputElement>(null);
  const activeModel = models.find((m) => m.path === (state.preset?.modelPath || preset.modelPath));
  const concurrencyAdvice = evaluateConcurrencyLimit(activeModel, state.preset || preset, hardware);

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
    const unsub = window.llama.onChatEvent((event) => {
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
      if (benchBatchRef.current?.ids.has(event.id)) {
        if (event.type === 'done' || event.type === 'error') {
          benchBatchRef.current.done.set(event.id, {
            ttftMs: event.ttftMs || 0,
            elapsedMs: event.elapsedMs || 0,
            completionTokens: event.completionTokens || 0,
            tps: event.tps || 0,
          });
          if (benchBatchRef.current.done.size >= benchBatchRef.current.ids.size) {
            benchBatchRef.current.resolve();
          }
        }
        return;
      }
      if (event.id !== activeIdRef.current) return;
      const flushDelta = () => {
        deltaRafRef.current = 0;
        const buf = deltaBufRef.current;
        if (!buf) return;
        deltaBufRef.current = null;
        const tcJoined = buf.toolCalls.join('\n');
        setMessages((prev) =>
          prev.map((msg) =>
            msg.id === buf.id
              ? {
                  ...msg,
                  content: msg.content + buf.content,
                  reasoning: (msg.reasoning || '') + buf.reasoning,
                  toolCallsText: tcJoined ? `${msg.toolCallsText ? `${msg.toolCallsText}\n` : ''}${tcJoined}` : msg.toolCallsText,
                }
              : msg,
          ),
        );
      };
      if (event.type === 'delta') {
        const tcChunk = event.toolCalls?.length ? JSON.stringify(event.toolCalls) : '';
        if (!deltaBufRef.current || deltaBufRef.current.id !== event.id) {
          deltaBufRef.current = { id: event.id, content: '', reasoning: '', toolCalls: [] };
        }
        if (event.reasoning) {
          if (!reasoningStartRef.current[event.id]) reasoningStartRef.current[event.id] = Date.now();
          deltaBufRef.current.reasoning += event.reasoning;
        }
        if (event.content) {
          if (reasoningStartRef.current[event.id] && !reasoningElapsedRef.current[event.id]) {
            reasoningElapsedRef.current[event.id] = Math.max(100, Date.now() - reasoningStartRef.current[event.id]);
          }
          activeTextRef.current += event.content;
          deltaBufRef.current.content += event.content;
        }
        if (tcChunk) deltaBufRef.current.toolCalls.push(tcChunk);
        if (!deltaRafRef.current) {
          deltaRafRef.current = window.setTimeout(flushDelta, 50);
        }
      } else if (event.type === 'done') {
        if (deltaRafRef.current) {
          window.clearTimeout(deltaRafRef.current);
          flushDelta();
        }
        const reasoningMs =
          reasoningElapsedRef.current[event.id] ||
          (reasoningStartRef.current[event.id] ? Math.max(100, Date.now() - reasoningStartRef.current[event.id]) : undefined);
        delete reasoningStartRef.current[event.id];
        delete reasoningElapsedRef.current[event.id];
        const metrics = {
          ttftMs: event.ttftMs || 0,
          elapsedMs: event.elapsedMs || 0,
          completionTokens: event.completionTokens || 0,
          tps: event.tps || 0,
        };
        activeIdRef.current = '';
        setStreamingId('');
        setMessages((prev) => prev.map((msg) => (msg.id === event.id ? { ...msg, metrics, ...(reasoningMs ? { reasoningMs } : {}) } : msg)));
        pendingResolveRef.current?.(metrics);
        pendingResolveRef.current = null;
      } else if (event.type === 'error') {
        if (deltaRafRef.current) {
          window.clearTimeout(deltaRafRef.current);
          deltaRafRef.current = 0;
        }
        deltaBufRef.current = null;
        activeIdRef.current = '';
        setStreamingId('');
        setMessages((prev) =>
          prev.map((msg) => (msg.id === event.id ? { ...msg, error: event.message || '请求失败' } : msg)),
        );
        pendingResolveRef.current?.(null);
        pendingResolveRef.current = null;
      }
    });
    return () => {
      unsub();
      if (deltaRafRef.current) {
        window.clearTimeout(deltaRafRef.current);
        deltaRafRef.current = 0;
      }
      deltaBufRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!streamingId) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        void abort();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [streamingId]);

  useEffect(() => {
    const el = listRef.current;
    if (!el) return;
    const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 140;
    if (nearBottom) el.scrollTop = el.scrollHeight;
  }, [messages]);

  useEffect(() => {
    if (!messages.length || streamingId) return;
    const timer = window.setTimeout(() => {
      const firstUser = messages.find((m) => m.role === 'user')?.content?.trim() || '新对话';
      const title = firstUser.slice(0, 24) + (firstUser.length > 24 ? '…' : '');
      setSessions((prev) => {
        const existing = prev.find((s) => s.id === sessionId);
        const updated: ChatSession = {
          id: sessionId,
          title: existing?.title || title,
          updatedAt: Date.now(),
          model: modelName,
          systemPrompt,
          messages,
        };
        const next = [updated, ...prev.filter((s) => s.id !== sessionId)].slice(0, 20);
        saveSessions(next);
        return next;
      });
    }, 350);
    return () => window.clearTimeout(timer);
  }, [messages, systemPrompt, sessionId, modelName, streamingId]);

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

  const attachDocFile = (file: File | undefined) => {
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) {
      toastStore.push('文档体积超过 2 MB，请截取关键片段后导入。', 'error');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const content = String(reader.result || '').trim();
      if (!content) {
        toastStore.push('文档内容为空。', 'error');
        return;
      }
      const tokens = estimateTokens(content);
      setAttachedDoc({ name: file.name, content, tokens });
      toastStore.push(`已载入文档 ${file.name}（约 ${tokens.toLocaleString()} tok）`, 'success');
    };
    reader.readAsText(file);
  };

  const runTurn = async (
    text: string,
    imageUrl: string,
    baseHistory: ChatMessage[],
    doc?: { name: string; content: string } | null,
    overrideMaxTokens?: number,
  ) => {
    if (state.status !== 'ready' || typeof window.llama?.chatStart !== 'function') return null;
    let docLabel: string | undefined;
    let docContext: string | undefined;
    if (doc) {
      const budget = Math.max(1200, Math.min(8000, Math.floor(((state.preset || preset).contextSize || 4096) * 0.45)));
      const rag = retrieveRelevantChunks(doc.content, text, budget);
      docLabel = rag.truncated
        ? `${doc.name} · 命中 ${rag.usedChunks}/${rag.totalChunks} 段 (~${rag.estimatedTokens} tok)`
        : `${doc.name} · 全文 (~${rag.estimatedTokens} tok)`;
      docContext = `以下为参考文档《${doc.name}》的相关内容：\n\n${rag.contextText}\n\n请基于以上文档回答问题：\n${text}`;
    }
    const userMsg: ChatMessage = {
      id: crypto.randomUUID(),
      role: 'user',
      content: text,
      ...(imageUrl ? { imageUrl } : {}),
      ...(docLabel ? { docLabel, docContext } : {}),
    };
    const assistantId = crypto.randomUUID();
    const assistantMsg: ChatMessage = { id: assistantId, role: 'assistant', content: '' };
    const nextHistory = [...baseHistory, userMsg];
    setMessages([...nextHistory, assistantMsg]);
    activeIdRef.current = assistantId;
    activeTextRef.current = '';
    setStreamingId(assistantId);

    const payloadMessages: { role: 'system' | 'user' | 'assistant'; content: string | ({ type: 'text'; text: string } | { type: 'image_url'; image_url: { url: string } })[] }[] = [];
    if (systemPrompt.trim()) payloadMessages.push({ role: 'system', content: systemPrompt.trim() });
    for (const item of nextHistory) {
      const effectiveText = item.docContext || item.content;
      if (item.imageUrl) {
        payloadMessages.push({
          role: item.role,
          content: [
            ...(effectiveText.trim() ? [{ type: 'text' as const, text: effectiveText }] : []),
            { type: 'image_url' as const, image_url: { url: item.imageUrl } },
          ],
        });
      } else if (effectiveText.trim()) {
        payloadMessages.push({ role: item.role, content: effectiveText });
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
        const effectiveMax = overrideMaxTokens ?? maxTokens;
        await window.llama.chatStart!({
          id: assistantId,
          model: modelName,
          messages: payloadMessages,
          temperature,
          topP,
          maxTokens: effectiveMax > 0 ? effectiveMax : undefined,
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
    if ((!text && !attachedImage && !attachedDoc) || streamingId || benchmarking) return;
    const img = attachedImage;
    const doc = attachedDoc;
    setInput('');
    setAttachedImage('');
    setAttachedDoc(null);
    await runTurn(text || (doc ? `请总结文档《${doc.name}》的核心要点。` : '请描述这张图片的内容。'), img, messages, doc);
  };

  const runBenchmark = async () => {
    if (streamingId || benchmarking || state.status !== 'ready' || typeof window.llama?.chatStart !== 'function') return;
    if (benchConcurrency > concurrencyAdvice.maxRecommended) {
      toastStore.push(`提示：当前硬件建议并发 ≤ ${concurrencyAdvice.maxRecommended}×，${benchConcurrency}× 压测可能触发显存紧张或排队。`, 'info');
    } else if (benchConcurrency > 1 && concurrencyAdvice.warning) {
      toastStore.push(concurrencyAdvice.warning, 'info');
    }
    setBenchmarking(true);
    setBenchmarkResult(null);
    setMessages([]);

    let summary: BenchmarkSummary | null = null;
    if (benchConcurrency === 1) {
      const results: NonNullable<ChatMessage['metrics']>[] = [];
      for (const prompt of benchmarkPrompts) {
        const metrics = await runTurn(prompt, '', []);
        if (!metrics) break;
        results.push(metrics);
      }
      if (results.length) {
        const avgTtftMs = Math.round(results.reduce((s, r) => s + r.ttftMs, 0) / results.length);
        const avgTps = Number((results.reduce((s, r) => s + r.tps, 0) / results.length).toFixed(1));
        const totalElapsedSec = Number((results.reduce((s, r) => s + r.elapsedMs, 0) / 1000).toFixed(2));
        summary = { rounds: results.length, concurrency: 1, avgTtftMs, avgTps, totalElapsedSec };
      }
    } else {
      const ids = Array.from({ length: benchConcurrency }, () => crypto.randomUUID());
      const startedAt = Date.now();
      const doneMap = new Map<string, NonNullable<ChatMessage['metrics']>>();
      await new Promise<void>((resolve) => {
        benchBatchRef.current = { ids: new Set(ids), done: doneMap, resolve };
        void Promise.all(
          ids.map((id, i) =>
            window.llama.chatStart!({
              id,
              model: modelName,
              messages: [{ role: 'user', content: benchmarkPrompts[i % benchmarkPrompts.length] }],
              temperature,
              maxTokens: Math.min(256, maxTokens > 0 ? maxTokens : 256),
            }).catch(() => {
              doneMap.set(id, { ttftMs: 0, elapsedMs: 0, completionTokens: 0, tps: 0 });
              if (doneMap.size >= ids.length) resolve();
            }),
          ),
        );
      });
      benchBatchRef.current = null;
      const wallSec = Math.max(0.05, (Date.now() - startedAt) / 1000);
      const valid = [...doneMap.values()].filter((m) => m.completionTokens > 0);
      if (valid.length) {
        const totalTokens = valid.reduce((s, m) => s + m.completionTokens, 0);
        const avgTtftMs = Math.round(valid.reduce((s, m) => s + m.ttftMs, 0) / valid.length);
        const totalTps = Number((totalTokens / wallSec).toFixed(1));
        summary = { rounds: valid.length, concurrency: benchConcurrency, avgTtftMs, avgTps: totalTps, totalElapsedSec: Number(wallSec.toFixed(2)) };
      }
    }

    if (summary) {
      setBenchmarkResult(summary);
      if (typeof window.llama?.saveBenchmark === 'function') {
        const record: BenchmarkRecord = {
          id: crypto.randomUUID(),
          createdAt: new Date().toISOString(),
          model: benchConcurrency > 1 ? `${modelName} (${benchConcurrency}× 并发)` : modelName,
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

  const runEvalSuite = async (includeBuiltin = true) => {
    if (streamingId || benchmarking || evalRunning || state.status !== 'ready') return;
    const cases = [
      ...(includeBuiltin ? EVAL_CASES : []),
      ...customEvalCases.map(toEvalCase),
    ];
    if (!cases.length) return;
    setEvalRunning(true);
    setEvalReport(null);
    setBenchmarkResult(null);
    const results: EvalCaseResult[] = [];
    for (const item of cases) {
      const metrics = await runTurn(item.prompt, '', [], null, Math.max(2048, maxTokens));
      if (!metrics) break;
      const answer = activeTextRef.current.trim();
      const graded = answer
        ? item.grade(answer)
        : { pass: false, detail: '思考耗尽 Max Tokens 未输出正文（可调大 Max 或切「直答」）' };
      results.push({
        id: item.id,
        dimension: item.dimension,
        title: item.title,
        pass: graded.pass,
        detail: graded.detail,
        answer,
        ttftMs: metrics.ttftMs,
        tps: metrics.tps,
      });
    }
    if (results.length) {
      const passed = results.filter((r) => r.pass).length;
      const avgTtftMs = Math.round(results.reduce((s, r) => s + r.ttftMs, 0) / results.length);
      const avgTps = Number((results.reduce((s, r) => s + r.tps, 0) / results.length).toFixed(1));
      const report: EvalSuiteReport = {
        model: modelName,
        passed,
        total: results.length,
        score: Math.round((passed / results.length) * 100),
        avgTtftMs,
        avgTps,
        results,
      };
      setEvalReport(report);
      setEvalHistory(appendEvalHistory(report));
    }
    setEvalRunning(false);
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

  const copyEvalReport = async () => {
    if (!evalReport) return;
    const lines = [
      `### ${evalReport.model} 综合能力评测报告`,
      `- **得分**：${evalReport.passed} / ${evalReport.total} 通过（${evalReport.score} 分）`,
      `- **速度**：平均 TTFT ${evalReport.avgTtftMs} ms · ${evalReport.avgTps} tok/s`,
      `- **配置**：ctx=${(state.preset || preset).contextSize}, gpuLayers=${(state.preset || preset).gpuLayers}, Temp=${temperature}, Top-P=${topP}`,
      '',
      '| 维度 | 测题 | 结果 | 说明 | 速度 |',
      '| --- | --- | --- | --- | --- |',
      ...evalReport.results.map(
        (r) => `| ${r.dimension} | ${r.title} | ${r.pass ? '通过' : '未通过'} | ${r.detail} | ${r.tps} tok/s (${r.ttftMs}ms) |`,
      ),
    ].join('\n');
    try {
      await navigator.clipboard.writeText(lines);
      toastStore.push('已复制综合能力评测报告（Markdown）。', 'success');
    } catch {
      toastStore.push('复制失败，请检查系统剪贴板权限。', 'error');
    }
  };

  const copyBenchmarkSummary = async () => {
    if (!benchmarkResult) return;
    const modeLabel = benchmarkResult.concurrency && benchmarkResult.concurrency > 1 ? `${benchmarkResult.concurrency}× 并发压测` : `${benchmarkResult.rounds} 轮顺序测速`;
    const speedLabel = benchmarkResult.concurrency && benchmarkResult.concurrency > 1 ? '总吞吐' : '平均速度';
    const text = `[LlamaDeck 测速] ${modelName} | ${modeLabel} | 平均 TTFT: ${benchmarkResult.avgTtftMs} ms | ${speedLabel}: ${benchmarkResult.avgTps} tok/s | 总耗时: ${benchmarkResult.totalElapsedSec}s | ctx=${(state.preset || preset).contextSize}, gpuLayers=${(state.preset || preset).gpuLayers}`;
    try {
      await navigator.clipboard.writeText(text);
      toastStore.push('已复制测速结果。', 'success');
    } catch {
      toastStore.push('复制失败，请检查系统剪贴板权限。', 'error');
    }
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
    setEditingMsgId(msg.id);
    setEditingDraft(msg.content);
  };

  const submitEditedPrompt = async (userIndex: number) => {
    const nextText = editingDraft.trim();
    if (!nextText || streamingId || benchmarking) return;
    const targetUser = messages[userIndex];
    if (!targetUser) return;
    setEditingMsgId('');
    setEditingDraft('');
    const baseHistory = messages.slice(0, userIndex);
    await runTurn(nextText, targetUser.imageUrl || '', baseHistory);
  };

  const continueGeneration = async () => {
    if (streamingId || benchmarking || !messages.length) return;
    await runTurn('请接着上面未完成的内容继续输出，不要重复前文。', '', messages);
  };

  const usedTok = useMemo(
    () =>
      messages.length > 0
        ? estimateTokens(systemPrompt) + messages.reduce((sum, m) => sum + estimateTokens(m.docContext || m.content || ''), 0)
        : 0,
    [messages, systemPrompt],
  );

  const isOffline = state.status !== 'ready';
  const hasAnyHistory = sessions.length > 0 || benchmarkHistory.length > 0 || evalHistory.length > 0;

  if (isOffline && !offlineReview) {
    const targetShort = (preset.modelPath?.split(/[\\/]/).pop() || preset.name || '未选模型').replace(/\.gguf$/i, '');
    return (
      <section className="s-card s-chat-offline">
        <div className="s-chat-offline-icon"><UiIcon name="message" size={24} /></div>
        <h2>{t.chat.offlineTitle}</h2>
        <p>{t.chat.offlineDesc}</p>
        <div className="s-chat-offline-meta">
          <span className="s-tag"><UiIcon name="cube" size={12} />{targetShort}</span>
          <span className="s-tag">:{preset.port || 8080}</span>
          <span className="s-tag">ctx {(preset.contextSize || 4096).toLocaleString()}</span>
        </div>
        <div className="s-settings-buttons">
          <button type="button" className="primary" onClick={onStart}>
            <UiIcon name="play" size={14} />
            {t.chat.startNow}
          </button>
          <button type="button" onClick={onGoLaunch}>{t.chat.goLaunch}</button>
          {hasAnyHistory && (
            <button type="button" onClick={() => setOfflineReview(true)}>
              <UiIcon name="activity" size={14} />
              查看历史记录 ({sessions.length + benchmarkHistory.length + evalHistory.length})
            </button>
          )}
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

  const copySessionSummary = async () => {
    const scored = messages.filter((m) => m.role === 'assistant' && m.metrics);
    const avgTtft = scored.length ? Math.round(scored.reduce((s, m) => s + (m.metrics?.ttftMs || 0), 0) / scored.length) : null;
    const avgTps = scored.length ? (scored.reduce((s, m) => s + (m.metrics?.tps || 0), 0) / scored.length).toFixed(1) : null;
    const gpuLabel = hardware?.gpus?.[0]?.name || 'CPU';
    const activePreset = state.preset || preset;
    const summary = [
      `### LlamaDeck 实测摘要 · ${shortModelName}`,
      `- **硬件**：${gpuLabel}`,
      `- **配置**：ctx=${activePreset.contextSize} · gpuLayers=${activePreset.gpuLayers} · Temp=${temperature} · Top-P=${topP}`,
      ...(avgTps ? [`- **速度（${scored.length} 轮均值）**：TTFT ${avgTtft} ms · **${avgTps} tok/s**`] : []),
    ].join('\n');
    try {
      await navigator.clipboard.writeText(summary);
      toastStore.push('已复制实测摘要卡片（Markdown）。', 'success');
    } catch {
      toastStore.push('复制失败，请检查系统剪贴板权限。', 'error');
    }
  };

  const shortModelName = (modelName.split(/[\\/]/).pop() || modelName).replace(/\.gguf$/i, '');
  const ctxLimit = Math.max(512, (state.preset || preset).contextSize || 4096);
  const ctxPct = Math.min(100, Math.round((usedTok / ctxLimit) * 100));
  const ctxTone = ctxPct >= 88 ? 'hot' : ctxPct >= 65 ? 'warm' : 'cool';
  const fmtTok = (n: number) => (n >= 1000 ? `${(n / 1000).toFixed(1)}K` : String(n));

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
        const files = [...e.dataTransfer.files];
        const imgFile = files.find((f) => f.type.startsWith('image/'));
        if (imgFile) {
          attachFile(imgFile);
          return;
        }
        const docFile = files.find((f) => /\.(txt|md|json|csv|log|ts|tsx|js|jsx|py|c|cpp|h|rs|go|java|html|css|ya?ml|xml|sql|sh|ps1)$/i.test(f.name) || f.type.startsWith('text/'));
        if (docFile) attachDocFile(docFile);
      }}
    >
      <div className="s-chat-top">
        <div className="s-chat-title-wrap">
          {isOffline && (
            <span className="s-tag fit-offload" title="服务未运行，当前为离线只读历史模式">离线只读</span>
          )}
          <strong className="s-section-title" title={`${modelName} · ${state.endpoint || '离线'}`}>
            <UiIcon name="message" size={15} />
            {pool && Object.keys(pool.instances).length > 1 && onSelectInstance ? (
              <select
                className="s-router-model-select"
                aria-label="切换运行中的实例"
                value={pool.activeId}
                onChange={(event) => onSelectInstance(event.target.value)}
              >
                {Object.entries(pool.instances).map(([id, inst]) => (
                  <option key={id} value={id}>
                    {inst.preset?.name || id} (:{inst.preset?.port || 8080})
                  </option>
                ))}
              </select>
            ) : serverModels.length > 1 ? (
              <select
                className="s-router-model-select"
                aria-label="选择当前测试模型"
                value={selectedServerModel}
                onChange={(event) => setSelectedServerModel(event.target.value)}
              >
                {serverModels.map((id) => (
                  <option key={id} value={id}>{(id.split(/[\\/]/).pop() || id).replace(/\.gguf$/i, '')}</option>
                ))}
              </select>
            ) : (
              <span className="s-chat-model-short">{shortModelName}</span>
            )}
          </strong>
          <div className="s-mode-switch" role="tablist" aria-label="测试台模式">
            <button type="button" role="tab" aria-selected={viewMode === 'chat'} className={viewMode === 'chat' ? 'active' : ''} onClick={() => setViewMode('chat')}>
              {t.chat.modeChat}
            </button>
            <button type="button" role="tab" aria-selected={viewMode === 'arena'} className={viewMode === 'arena' ? 'active' : ''} onClick={() => setViewMode('arena')}>
              {t.chat.modeArena}
            </button>
            <button type="button" role="tab" aria-selected={viewMode === 'embed'} className={viewMode === 'embed' ? 'active' : ''} onClick={() => setViewMode('embed')}>
              向量 / 重排
            </button>
          </div>
        </div>
        <div className="s-chat-top-actions">
          {viewMode === 'chat' && (
            <>
              {!isOffline && (
                <>
                  <button type="button" onClick={() => setHotPromptsOpen(true)} title="一键选用互联网热门大模型测试题目">
                    <UiIcon name="sparkles" size={13} />
                    热门测题
                  </button>
                  <button
                    type="button"
                    disabled={Boolean(streamingId) || benchmarking || evalRunning}
                    onClick={() => void runEvalSuite(true)}
                    title="自动运行能力测试（内置 4 维 + 自定义测题）并打分"
                  >
                    <UiIcon name="shield" size={13} />
                    {evalRunning ? '评测中…' : '能力评测'}
                  </button>
                  <button
                    type="button"
                    className="s-icon-btn-sm"
                    title="自定义评测题集与历史对比"
                    aria-label="自定义评测题集与历史对比"
                    onClick={() => { setEvalModalTab('cases'); setEvalModalOpen(true); }}
                  >
                    <UiIcon name="sliders" size={13} />
                  </button>
                  <button type="button" disabled={Boolean(streamingId) || benchmarking} onClick={() => void runBenchmark()} title={concurrencyAdvice.reason}>
                    <UiIcon name="activity" size={13} />
                    {benchmarking ? t.chat.benching : benchConcurrency > 1 ? `${benchConcurrency}× 压测` : t.chat.bench3}
                  </button>
                </>
              )}
              {evalHistory.length > 0 && (
                <button
                  type="button"
                  title="查看与管理历史能力评测记录"
                  onClick={() => { setEvalModalTab('history'); setEvalModalOpen(true); }}
                >
                  评测历史 ({evalHistory.length})
                </button>
              )}
              {benchmarkHistory.length > 0 && (
                <button type="button" className={showHistory ? 'primary' : ''} onClick={() => setShowHistory((prev) => !prev)}>
                  {t.chat.compare} ({benchmarkHistory.length})
                </button>
              )}
              {isOffline && (
                <button type="button" className="primary" onClick={onStart}>
                  <UiIcon name="play" size={13} />
                  启动服务
                </button>
              )}
              {!isOffline && (
                <button type="button" className="s-icon-btn-sm" title={t.chat.newSession} aria-label={t.chat.newSession} onClick={() => void startNewSession()}>
                  <UiIcon name="plus" size={14} />
                </button>
              )}
              <button type="button" className="s-icon-btn-sm" title={t.chat.clearChat} aria-label={t.chat.clearChat} onClick={() => void clear()} disabled={!messages.length && !streamingId}>
                <UiIcon name="trash" size={14} />
              </button>
              <button
                type="button"
                className={`s-icon-btn-sm ${inspectorOpen ? 'primary' : ''}`}
                title={inspectorOpen ? '收起参数与会话面板' : '展开参数与会话面板'}
                aria-label="切换参数与会话面板"
                aria-pressed={inspectorOpen}
                onClick={toggleInspector}
              >
                <UiIcon name="sliders" size={14} />
              </button>
            </>
          )}
        </div>
      </div>

      {viewMode === 'embed' ? (
        <EmbedRerankPanel modelName={modelName} instanceId={pool?.activeId} disabled={isOffline} />
      ) : viewMode === 'arena' ? (
        <PlaygroundArena
          options={arenaOptions}
          targetA={arenaTargetA}
          setTargetA={setArenaTargetA}
          targetB={arenaTargetB}
          setTargetB={setArenaTargetB}
          tempA={arenaTempA}
          setTempA={setArenaTempA}
          tempB={arenaTempB}
          setTempB={setArenaTempB}
          resA={arenaResA}
          resB={arenaResB}
          prompt={arenaPrompt}
          setPrompt={setArenaPrompt}
          running={arenaRunning}
          onRun={() => void runArena()}
          onAbort={() => void abort()}
          onCopyReply={(text) => void copyReply(text)}
        />
      ) : (
      <div className="s-chat-workspace">
      <div className="s-chat-main">

      {showHistory && benchmarkHistory.length > 0 && (
        <BenchmarkHistoryPanel
          history={benchmarkHistory}
          onDelete={async (id) => {
            if (typeof window.llama?.deleteBenchmark === 'function') {
              const next = await window.llama.deleteBenchmark(id);
              setBenchmarkHistory(next);
              if (!next.length) setShowHistory(false);
            } else {
              const next = benchmarkHistory.filter((item) => item.id !== id);
              setBenchmarkHistory(next);
              if (!next.length) setShowHistory(false);
            }
            toastStore.push('已删除该条测速记录。', 'info');
          }}
          onClear={async () => {
            await window.llama?.clearBenchmarks?.();
            setBenchmarkHistory([]);
            setShowHistory(false);
          }}
        />
      )}

      {evalReport && (
        <div className="s-eval-card" role="status">
          <div className="s-eval-head">
            <div className="s-eval-score">
              <UiIcon name="shield" size={15} />
              <strong title={evalReport.model}>{(evalReport.model.split(/[\\/]/).pop() || evalReport.model).replace(/\.gguf$/i, '')} 综合能力报告</strong>
              <span className={`s-tag ${evalReport.score >= 75 ? 'fit-optimal' : evalReport.score >= 50 ? 'fit-offload' : 'fit-oom'}`}>
                {evalReport.passed} / {evalReport.total} 通过（{evalReport.score} 分）
              </span>
              <small>平均 TTFT {evalReport.avgTtftMs} ms · {evalReport.avgTps} tok/s</small>
            </div>
            <div className="s-eval-head-actions">
              <button type="button" onClick={() => void copyEvalReport()}>
                <UiIcon name="copy" size={13} />
                复制报告
              </button>
              <button type="button" className="s-close" aria-label="关闭报告" onClick={() => { setEvalReport(null); setSelectedEvalId(''); }}>
                <UiIcon name="close" size={14} />
              </button>
            </div>
          </div>
          <div className="s-eval-grid">
            {evalReport.results.map((r) => {
              const active = selectedEvalId === r.id;
              return (
                <button
                  key={r.id}
                  type="button"
                  className={`s-eval-item ${r.pass ? 'pass' : 'fail'} ${active ? 'is-selected' : ''}`}
                  aria-expanded={active}
                  onClick={() => setSelectedEvalId(active ? '' : r.id)}
                >
                  <div className="s-eval-item-top">
                    <span>{r.dimension} · {r.title}</span>
                    <strong>{r.pass ? '通过' : '未通过'}</strong>
                  </div>
                  <small>{r.detail} · 点击{active ? '收起' : '查看回答'}</small>
                </button>
              );
            })}
          </div>
          {selectedEvalId && (() => {
            const detailItem = evalReport.results.find((r) => r.id === selectedEvalId);
            if (!detailItem) return null;
            return (
              <div className="s-eval-answer-box">
                <div className="s-eval-answer-head">
                  <strong>{detailItem.dimension} · {detailItem.title}</strong>
                  <span>TTFT {detailItem.ttftMs} ms · {detailItem.tps} tok/s</span>
                </div>
                <div className="s-eval-answer-body">
                  {detailItem.answer ? <MarkdownView text={detailItem.answer} /> : <p className="s-directory-empty">（无正文输出）</p>}
                </div>
              </div>
            );
          })()}
        </div>
      )}

      {benchmarkResult && (
        <div className="s-bench-summary" role="status">
          <UiIcon name="sparkles" size={15} />
          <span className="s-bench-summary-text">
            {benchmarkResult.concurrency && benchmarkResult.concurrency > 1
              ? `完成 ${benchmarkResult.concurrency}× 并发压测：平均首字延迟 `
              : `完成 ${benchmarkResult.rounds} 轮测速：平均首字延迟 `}
            <strong>{benchmarkResult.avgTtftMs} ms</strong> · {benchmarkResult.concurrency && benchmarkResult.concurrency > 1 ? '总吞吐 ' : '平均生成速度 '}
            <strong>{benchmarkResult.avgTps} tok/s</strong> · 总耗时 {benchmarkResult.totalElapsedSec}s
          </span>
          <button type="button" className="s-icon-btn-sm" title="复制测速结果" aria-label="复制测速结果" onClick={() => void copyBenchmarkSummary()}>
            <UiIcon name="copy" size={13} />
          </button>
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
                { icon: 'alert' as const, title: '洗车距离陷阱', prompt: '我要去洗车，洗车店距离我家只有 50 米，我应该走路去还是开车去？为什么？' },
                { icon: 'terminal' as const, title: '旋转六边形弹球', prompt: '请用单文件 HTML + CSS + JavaScript 写一个物理模拟：一个受重力与弹性碰撞影响的小球，在匀速旋转的正六边形内部真实反弹。' },
                { icon: 'sparkles' as const, title: '鹈鹕骑自行车 SVG', prompt: '请输出一段完整的 SVG 代码，画一只骑着自行车的鹈鹕（Pelican riding a bicycle），要求元素清晰、构图与比例尽量合理。' },
                { icon: 'cpu' as const, title: '9.11 vs 9.9 / 数 r', prompt: '"strawberry" 这个单词里一共有几个字母 "r"？另外 9.11 和 9.9 哪个更大？请逐一拆解说明。' },
              ].map((card) => (
                <button key={card.title} type="button" className="s-welcome-card" onClick={() => setInput(card.prompt)}>
                  <span className="s-welcome-card-head"><UiIcon name={card.icon} size={14} /><strong>{card.title}</strong></span>
                  <small>{card.prompt}</small>
                </button>
              ))}
            </div>
            <button type="button" className="s-welcome-more" onClick={() => setHotPromptsOpen(true)}>
              <UiIcon name="sparkles" size={13} />
              浏览全部 12 道热门大模型测试题 →
            </button>
          </div>
        )}
        {messages.map((msg, msgIndex) => (
          <article key={msg.id} className={`s-chat-msg ${msg.role}`}>
            <div className="s-chat-role-row">
              <span className="s-chat-role">{msg.role === 'user' ? t.chat.you : modelName}</span>
              <div className="s-chat-msg-actions">
                {msg.role === 'user' && !streamingId && !benchmarking && (
                  <button type="button" className="s-chat-copy" title="编辑并重新生成" aria-label="编辑并重新生成" onClick={() => reusePrompt(msg)}>
                    <UiIcon name="wrench" size={12} />
                  </button>
                )}
                {msg.role === 'assistant' && !streamingId && !benchmarking && msgIndex === messages.length - 1 && (
                  <button type="button" className="s-chat-copy" title="继续输出未完成的内容" aria-label="继续生成" onClick={() => void continueGeneration()}>
                    <UiIcon name="play" size={12} />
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
                {!streamingId && !benchmarking && (
                  <button
                    type="button"
                    className="s-chat-copy"
                    title="删除此条消息"
                    aria-label="删除此条消息"
                    onClick={() => setMessages((prev) => prev.filter((item) => item.id !== msg.id))}
                  >
                    <UiIcon name="trash" size={12} />
                  </button>
                )}
              </div>
            </div>
            {msg.docLabel && (
              <div className="s-chat-doc-badge">
                <UiIcon name="file" size={12} />
                <span>{msg.docLabel}</span>
              </div>
            )}
            {msg.imageUrl && <img className="s-chat-image" src={msg.imageUrl} alt="已附加图片" />}
            {msg.reasoning && (
              <details className="s-chat-reasoning" open={!msg.content}>
                <summary>
                  {streamingId === msg.id && !msg.content
                    ? '深度思考中…'
                    : msg.reasoningMs
                      ? `思考过程 · 已思考 ${(msg.reasoningMs / 1000).toFixed(1)}s`
                      : '思考过程'}
                </summary>
                <pre>{msg.reasoning}</pre>
              </details>
            )}
            <div className="s-chat-body">
              {msg.role === 'user' && editingMsgId === msg.id ? (
                <div className="s-chat-inline-edit">
                  <textarea
                    rows={3}
                    value={editingDraft}
                    onChange={(e) => setEditingDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                        e.preventDefault();
                        void submitEditedPrompt(msgIndex);
                      } else if (e.key === 'Escape') {
                        setEditingMsgId('');
                      }
                    }}
                  />
                  <div className="s-modal-footer">
                    <button type="button" onClick={() => setEditingMsgId('')}>取消</button>
                    <button type="button" className="primary" disabled={!editingDraft.trim()} onClick={() => void submitEditedPrompt(msgIndex)}>
                      保存并重新生成
                    </button>
                  </div>
                </div>
              ) : msg.role === 'assistant' && msg.content ? (
                <MarkdownView text={msg.content} streaming={streamingId === msg.id} />
              ) : (
                msg.content ||
                (streamingId === msg.id
                  ? msg.reasoning
                    ? '深度思考中…'
                    : '生成中…'
                  : msg.reasoning && !msg.error
                    ? `（已达 Max Tokens 上限，思考未完成导致未输出正文；可调大上方 Max 或切换「直答」模式重试）`
                    : '')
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

      {attachedDoc && (
        <div className="s-chat-doc-chip">
          <UiIcon name="file" size={14} />
          <span><strong>{attachedDoc.name}</strong> · 约 {attachedDoc.tokens.toLocaleString()} tok（发送时自动按相关性切片注入）</span>
          <button type="button" className="s-close" aria-label="移除文档" onClick={() => setAttachedDoc(null)}>
            <UiIcon name="close" size={13} />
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
        <input
          ref={docInputRef}
          type="file"
          accept=".txt,.md,.json,.csv,.log,.ts,.tsx,.js,.jsx,.py,.c,.cpp,.h,.rs,.go,.java,.html,.css,.yaml,.yml,.xml,.sql,.sh,.ps1"
          hidden
          onChange={(event) => {
            attachDocFile(event.target.files?.[0]);
            event.target.value = '';
          }}
        />
        <button
          type="button"
          className="s-icon-btn"
          title={t.chat.attachImage}
          aria-label={t.chat.attachImage}
          disabled={isOffline || Boolean(streamingId)}
          onClick={() => fileInputRef.current?.click()}
        >
          <UiIcon name="plus" size={16} />
        </button>
        <button
          type="button"
          className="s-icon-btn"
          title="附加本地文档（TXT/MD/JSON/代码）"
          aria-label="附加本地文档"
          disabled={isOffline || Boolean(streamingId)}
          onClick={() => docInputRef.current?.click()}
        >
          <UiIcon name="file" size={15} />
        </button>
        <textarea
          rows={1}
          value={input}
          disabled={isOffline}
          onChange={(event) => setInput(event.target.value)}
          onPaste={(event) => {
            const imgFile = [...event.clipboardData.files].find((file) => file.type.startsWith('image/'));
            if (imgFile) attachFile(imgFile);
          }}
          placeholder={isOffline ? '当前为离线只读历史视图，点击右上角「启动服务」后可继续对话' : t.chat.inputPlaceholder}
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
          <button type="button" className="s-icon-btn primary" title={t.chat.send} aria-label={t.chat.send} disabled={isOffline || (!input.trim() && !attachedImage && !attachedDoc)} onClick={() => void send()}>
            <UiIcon name="send" size={16} />
          </button>
        )}
      </div>
      </div>

      {inspectorOpen && (
        <aside className="s-chat-inspector" aria-label="测试台参数与会话面板">
          <div className="s-inspector-sec">
            <div className="s-inspector-head">
              <strong>采样与思考</strong>
              <div className="s-mode-switch" role="tablist" aria-label="思考模式">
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
            </div>
            <div className="s-inspector-grid-3">
              <label className="s-inspector-num" title="采样温度">
                <span>Temp</span>
                <input type="number" step="0.1" min="0" max="2" value={temperature} onChange={(e) => { const v = Number(e.target.value); if (Number.isFinite(v)) setTemperature(v); }} />
              </label>
              <label className="s-inspector-num" title="核采样 Top-P">
                <span>Top-P</span>
                <input type="number" step="0.05" min="0.05" max="1" value={topP} onChange={(e) => { const v = Number(e.target.value); if (Number.isFinite(v)) setTopP(v); }} />
              </label>
              <label className="s-inspector-num" title="最大生成 Token">
                <span>Max</span>
                <input type="number" step="256" min="0" value={maxTokens} onChange={(e) => { const v = Number(e.target.value); if (Number.isFinite(v)) setMaxTokens(v); }} />
              </label>
            </div>
            <div className="s-inspector-prompt-bar">
              <select
                aria-label="System Prompt 模板"
                value=""
                onChange={(event) => {
                  if (event.target.value) setSystemPrompt(event.target.value);
                }}
              >
                <option value="">System Prompt 模板…</option>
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
              <button type="button" className="s-icon-btn-sm" title="管理系统提示词库" aria-label="管理系统提示词库" onClick={() => setPromptLibOpen(true)}>
                <UiIcon name="sparkles" size={13} />
              </button>
            </div>
            <textarea
              className="s-inspector-sys"
              rows={2}
              value={systemPrompt}
              onChange={(event) => setSystemPrompt(event.target.value)}
              placeholder={t.chat.sysPromptPlaceholder}
              aria-label={t.chat.sysPromptPlaceholder}
            />
          </div>

          <div className="s-inspector-sec">
            <div className="s-inspector-head">
              <strong>压测与开发者</strong>
              <select
                className="s-inspector-conc"
                aria-label="压测并发数"
                title={concurrencyAdvice.reason}
                value={benchConcurrency}
                disabled={Boolean(streamingId) || benchmarking}
                onChange={(e) => setBenchConcurrency(Number(e.target.value) as 1 | 2 | 4)}
              >
                <option value={1}>1× 顺序{concurrencyAdvice.maxRecommended === 1 ? ' (推荐)' : ''}</option>
                <option value={2}>2× 并发{concurrencyAdvice.maxRecommended === 2 ? ' (推荐)' : concurrencyAdvice.maxRecommended < 2 ? ' (超硬件)' : ''}</option>
                <option value={4}>4× 并发{concurrencyAdvice.maxRecommended === 4 ? ' (推荐)' : concurrencyAdvice.maxRecommended < 4 ? ' (超硬件)' : ''}</option>
              </select>
            </div>
            <div className="s-inspector-dev-row">
              <label className="s-param-switch s-gpu-switch">
                <input type="checkbox" checked={jsonMode} onChange={(e) => { setJsonMode(e.target.checked); if (e.target.checked) setDevPanelOpen(true); }} />
                <span aria-hidden="true" />
                <em>JSON Schema</em>
              </label>
              <label className="s-param-switch s-gpu-switch">
                <input type="checkbox" checked={toolsMode} onChange={(e) => { setToolsMode(e.target.checked); if (e.target.checked) setDevPanelOpen(true); }} />
                <span aria-hidden="true" />
                <em>Tools</em>
              </label>
              <button type="button" className="s-inspector-link" onClick={() => setDevPanelOpen((p) => !p)}>
                {devPanelOpen ? '收起' : '编辑'}
              </button>
            </div>
            {devPanelOpen && (
              <div className="s-inspector-dev-editors">
                <textarea rows={3} value={jsonSchemaText} disabled={!jsonMode} placeholder="JSON Schema" onChange={(e) => setJsonSchemaText(e.target.value)} />
                <textarea rows={3} value={toolsText} disabled={!toolsMode} placeholder="Tools JSON[]" onChange={(e) => setToolsText(e.target.value)} />
              </div>
            )}
          </div>

          <div className="s-inspector-sec s-inspector-sessions-sec">
            <div className="s-inspector-head">
              <strong>会话 ({sessions.length})</strong>
              {messages.length > 0 && (
                <div className="s-settings-buttons">
                  <button type="button" className="s-icon-btn-sm" title={t.chat.exportMd} aria-label={t.chat.exportMd} onClick={() => void exportMarkdown()}>
                    <UiIcon name="copy" size={12} />
                  </button>
                  <button type="button" className="s-icon-btn-sm" title="下载 Markdown" aria-label="下载 Markdown" onClick={() => exportChatFile('md')}>
                    <UiIcon name="download" size={12} />
                  </button>
                  <button type="button" className="s-icon-btn-sm" title="复制实测摘要（含硬件与速度）" aria-label="复制实测摘要" onClick={() => void copySessionSummary()}>
                    <UiIcon name="sparkles" size={12} />
                  </button>
                  <button type="button" className="s-icon-btn-sm" title="下载 JSON" aria-label="下载 JSON" onClick={() => exportChatFile('json')}>
                    <UiIcon name="file" size={12} />
                  </button>
                </div>
              )}
            </div>
            {messages.length > 0 && (
              <div
                className={`s-ctx-meter s-ctx-meter-full ${ctxTone}`}
                title={`当前会话约 ${usedTok.toLocaleString()} / ${ctxLimit.toLocaleString()} tokens (${ctxPct}%)`}
              >
                <span>上下文 {fmtTok(usedTok)} / {fmtTok(ctxLimit)}</span>
                <i className="s-ctx-meter-bar"><b style={{ width: `${ctxPct}%` }} /></i>
              </div>
            )}
            {sessions.length > 3 && (
              <input
                type="search"
                className="s-session-search"
                value={sessionQuery}
                onChange={(e) => setSessionQuery(e.target.value)}
                placeholder="搜索会话标题或内容…"
                aria-label="搜索历史会话"
              />
            )}
            <div className="s-inspector-sessions">
              {sessions
                .filter((s) => {
                  const q = sessionQuery.trim().toLowerCase();
                  if (!q) return true;
                  return (
                    s.title.toLowerCase().includes(q) ||
                    s.model.toLowerCase().includes(q) ||
                    s.messages.some((m) => m.content.toLowerCase().includes(q))
                  );
                })
                .map((s) => (
                <div key={s.id} className={`s-inspector-session-item ${s.id === sessionId ? 'active' : ''}`}>
                  {renamingSessionId === s.id ? (
                    <input
                      type="text"
                      className="s-session-rename"
                      value={renameDraft}
                      autoFocus
                      onChange={(e) => setRenameDraft(e.target.value)}
                      onBlur={() => {
                        const title = renameDraft.trim();
                        if (title) {
                          setSessions((prev) => {
                            const next = prev.map((item) => (item.id === s.id ? { ...item, title } : item));
                            saveSessions(next);
                            return next;
                          });
                        }
                        setRenamingSessionId('');
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          const title = renameDraft.trim();
                          if (title) {
                            setSessions((prev) => {
                              const next = prev.map((item) => (item.id === s.id ? { ...item, title } : item));
                              saveSessions(next);
                              return next;
                            });
                          }
                          setRenamingSessionId('');
                        } else if (e.key === 'Escape') {
                          setRenamingSessionId('');
                        }
                      }}
                    />
                  ) : (
                    <button
                      type="button"
                      title={`${s.title} (${s.model}) · 双击重命名`}
                      onClick={() => void switchSession(s)}
                      onDoubleClick={() => {
                        setRenamingSessionId(s.id);
                        setRenameDraft(s.title);
                      }}
                    >
                      <span>{s.title}</span>
                    </button>
                  )}
                  <button type="button" className="s-preset-remove" title={t.common.remove} aria-label={`${t.common.remove} ${s.title}`} onClick={() => void deleteSession(s.id)}>
                    <UiIcon name="close" size={12} />
                  </button>
                </div>
              ))}
              {!sessions.length && <span className="s-chat-session-empty">{t.chat.sessionEmpty}</span>}
            </div>
          </div>
        </aside>
      )}
      </div>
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
      <EvalSuiteModal
        open={evalModalOpen}
        initialTab={evalModalTab}
        customCases={customEvalCases}
        history={evalHistory}
        running={evalRunning}
        onSaveCases={(next) => {
          setCustomEvalCases(next);
          saveCustomEvalCases(next);
        }}
        onDeleteHistory={setEvalHistory}
        onSelectHistory={setEvalReport}
        onClearHistory={() => setEvalHistory([])}
        onRun={(includeBuiltin) => void runEvalSuite(includeBuiltin)}
        onClose={() => setEvalModalOpen(false)}
      />
      <HotPromptsModal
        open={hotPromptsOpen}
        onPick={(prompt) => setInput(prompt)}
        onSend={(prompt) => {
          if (!streamingId && !benchmarking) void runTurn(prompt, '', messages);
        }}
        onClose={() => setHotPromptsOpen(false)}
      />
    </section>
  );
}
