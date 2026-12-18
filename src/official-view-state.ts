type View = { open: boolean; query: string; showAll: boolean };
const views = new Map<string, View>();
const listeners = new Set<() => void>();
export const officialViews = {
  get(id: string): View {
    if (!views.has(id)) views.set(id, { open: false, query: '', showAll: false });
    return views.get(id)!;
  },
  update(id: string, change: Partial<View>) {
    views.set(id, { ...officialViews.get(id), ...change });
    listeners.forEach(listener => listener());
  },
  subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
  clear(id: string) { views.delete(id); listeners.forEach(listener => listener()); },
};
