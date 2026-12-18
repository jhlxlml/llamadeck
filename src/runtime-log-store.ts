export type LiveSpeed = {
  promptTps?: number;
  evalTps?: number;
  updatedAt?: number;
};

let snapshot = '';
let speed: LiveSpeed = {};
const listeners = new Set<() => void>();
const speedListeners = new Set<() => void>();
let timer: ReturnType<typeof setTimeout> | undefined;

function parseSpeed(chunk: string) {
  let changed = false;
  const promptMatch = chunk.match(/prompt eval time\s*=.*?\(\s*([0-9]+(?:\.[0-9]+)?)\s*tokens per second/i);
  if (promptMatch) {
    speed = { ...speed, promptTps: Number(promptMatch[1]), updatedAt: Date.now() };
    changed = true;
  }
  const evalMatch = chunk.match(/(?:^|\n)\s*(?:llama_perf_context_print:\s*)?eval time\s*=.*?\(\s*([0-9]+(?:\.[0-9]+)?)\s*tokens per second/i);
  if (evalMatch) {
    speed = { ...speed, evalTps: Number(evalMatch[1]), updatedAt: Date.now() };
    changed = true;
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
    listeners.forEach((listener) => listener());
    speedListeners.forEach((listener) => listener());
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
