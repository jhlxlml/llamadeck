let snapshot = '';
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setTimeout> | undefined;
export const runtimeLogs = {
  getSnapshot: () => snapshot,
  subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
  append(text: string) { snapshot = (snapshot + text).slice(-60000); if (!timer) timer = setTimeout(() => { timer = undefined; listeners.forEach(listener => listener()); }, 150); },
  clear() { clearTimeout(timer); timer = undefined; snapshot = ''; listeners.forEach(listener => listener()); },
};
