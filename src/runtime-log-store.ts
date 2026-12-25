export type LiveSpeed = {
  promptTps?: number;
  evalTps?: number;
  avgEvalTps?: number;
  requests?: number;
  totalPromptTokens?: number;
  totalEvalTokens?: number;
  draftAcceptRate?: number;
  history?: number[];
  updatedAt?: number;
};

export type ApiTrafficEntry = {
  id: string;
  at: number;
  method: string;
  path: string;
  status: number;
  promptTokens?: number;
  evalTokens?: number;
  evalTps?: number;
};

let snapshot = '';
let speed: LiveSpeed = {};
let traffic: ApiTrafficEntry[] = [];
const listeners = new Set<() => void>();
const speedListeners = new Set<() => void>();
const trafficListeners = new Set<() => void>();
let lastPromptTokens = 0;
let timer: ReturnType<typeof setTimeout> | undefined;

function parseSpeed(chunk: string) {
  let changed = false;
  const promptMatch = chunk.match(/prompt eval time\s*=\s*[0-9.]+\s*ms\s*\/\s*(\d+)\s*(?:tokens|runs).*?\(\s*(?:[0-9.]+\s*ms per token,\s*)?([0-9]+(?:\.[0-9]+)?)\s*tokens per second/i);
  if (promptMatch) {
    const promptTokens = Number(promptMatch[1]) || 0;
    lastPromptTokens = promptTokens;
    speed = {
      ...speed,
      promptTps: Number(promptMatch[2]),
      totalPromptTokens: (speed.totalPromptTokens || 0) + promptTokens,
      updatedAt: Date.now(),
    };
    changed = true;
  }
  const evalMatch = chunk.match(/(?:^|\n)\s*(?:llama_perf_context_print:\s*)?eval time\s*=\s*[0-9.]+\s*ms\s*\/\s*(\d+)\s*(?:tokens|runs).*?\(\s*(?:[0-9.]+\s*ms per token,\s*)?([0-9]+(?:\.[0-9]+)?)\s*tokens per second/i);
  if (evalMatch) {
    const evalTokens = Number(evalMatch[1]) || 0;
    const evalTps = Number(evalMatch[2]);
    const history = [...(speed.history || []), evalTps].slice(-20);
    const avgEvalTps = Number((history.reduce((s, v) => s + v, 0) / history.length).toFixed(1));
    speed = {
      ...speed,
      evalTps,
      avgEvalTps,
      history,
      requests: (speed.requests || 0) + 1,
      totalEvalTokens: (speed.totalEvalTokens || 0) + evalTokens,
      updatedAt: Date.now(),
    };
    changed = true;
    // Attach eval metrics to the most recent pending API call if within 3s
    if (traffic.length && Date.now() - traffic[0].at < 3000 && !traffic[0].evalTps) {
      traffic = [{ ...traffic[0], promptTokens: lastPromptTokens || traffic[0].promptTokens, evalTokens, evalTps }, ...traffic.slice(1)];
      trafficListeners.forEach((l) => l());
    }
  }
  // Parse llama-server HTTP request log lines (e.g. "request: POST /v1/chat/completions 127.0.0.1 200")
  const reqRegex = /\b(GET|POST|PUT|DELETE)\s+(\/[^\s"']+)\s+(?:[\d.:a-fA-F]+\s+)?(\d{3})\b/g;
  let reqMatch: RegExpExecArray | null;
  let trafficChanged = false;
  while ((reqMatch = reqRegex.exec(chunk)) !== null) {
    const reqPath = reqMatch[2];
    if (reqPath === '/health' || reqPath === '/slots') continue;
    traffic = [
      {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        at: Date.now(),
        method: reqMatch[1],
        path: reqPath,
        status: Number(reqMatch[3]),
      },
      ...traffic,
    ].slice(0, 40);
    trafficChanged = true;
  }
  if (trafficChanged) trafficListeners.forEach((l) => l());
  const acceptPctMatch = chunk.match(/(?:accept(?:ed|ance)?(?:\s+rate)?\s*[:=]\s*|\()([0-9]+(?:\.[0-9]+)?)\s*%/i);
  const draftContext = /(?:draft|speculat)/i.test(chunk);
  if (draftContext && acceptPctMatch) {
    const pct = Number(acceptPctMatch[1]);
    if (Number.isFinite(pct) && pct >= 0 && pct <= 100) {
      speed = { ...speed, draftAcceptRate: Number(pct.toFixed(1)), updatedAt: Date.now() };
      changed = true;
    }
  }
  if (changed) speedListeners.forEach((listener) => listener());
}

export const runtimeLogs = {
  getSnapshot: () => snapshot,
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
  append(text: string) {
    snapshot = (snapshot + text).slice(-60000);
    parseSpeed(text);
    if (!timer) {
      timer = setTimeout(() => {
        timer = undefined;
        listeners.forEach((listener) => listener());
      }, 150);
    }
  },
  clear() {
    clearTimeout(timer);
    timer = undefined;
    snapshot = '';
    speed = {};
    traffic = [];
    listeners.forEach((listener) => listener());
    speedListeners.forEach((listener) => listener());
    trafficListeners.forEach((listener) => listener());
  },
};

export const runtimeTraffic = {
  getSnapshot: () => traffic,
  subscribe(listener: () => void) {
    trafficListeners.add(listener);
    return () => {
      trafficListeners.delete(listener);
    };
  },
  clear() {
    traffic = [];
    trafficListeners.forEach((listener) => listener());
  },
};

export const runtimeSpeed = {
  getSnapshot: () => speed,
  subscribe(listener: () => void) {
    speedListeners.add(listener);
    return () => {
      speedListeners.delete(listener);
    };
  },
  reset() {
    speed = {};
    speedListeners.forEach((listener) => listener());
  },
};
