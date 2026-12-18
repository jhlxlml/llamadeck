export type ToastKind = 'info' | 'success' | 'warning' | 'error';

export type ToastItem = {
  id: number;
  message: string;
  kind: ToastKind;
};

let seq = 0;
let items: ToastItem[] = [];
const timers = new Map<number, ReturnType<typeof setTimeout>>();
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((listener) => listener());

function inferKind(message: string): ToastKind {
  if (/失败|错误|无法|无效|缺少|冲突|异常/.test(message)) return 'error';
  if (/警告|未应用|注意|提醒|已取消|已移除|无法读取/.test(message)) return 'warning';
  if (/已保存|已复制|已导出|已导入|已恢复|已清理/.test(message)) return 'success';
  return 'info';
}

export const toastStore = {
  getSnapshot: () => items,
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
  dismiss(id: number) {
    const timer = timers.get(id);
    if (timer) {
      clearTimeout(timer);
      timers.delete(id);
    }
    const next = items.filter((item) => item.id !== id);
    if (next.length !== items.length) {
      items = next;
      emit();
    }
  },
  push(message: string, kind?: ToastKind) {
    const trimmed = message.trim();
    if (!trimmed) return;
    const resolvedKind = kind || inferKind(trimmed);
    const id = ++seq;
    items = [...items.slice(-3), { id, message: trimmed, kind: resolvedKind }];
    emit();
    const duration = resolvedKind === 'error' ? 7500 : resolvedKind === 'warning' ? 5500 : 3800;
    const timer = setTimeout(() => toastStore.dismiss(id), duration);
    timers.set(id, timer);
  },
  clear() {
    for (const timer of timers.values()) clearTimeout(timer);
    timers.clear();
    if (items.length) {
      items = [];
      emit();
    }
  },
};
