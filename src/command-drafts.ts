type Draft = { base: string; value: string; shell: 'cmd' | 'powershell'; stale?: boolean };
const drafts = new Map<string, Draft>();
const listeners = new Set<() => void>();
const emit = () => listeners.forEach(listener => listener());
export const commandDrafts = {
  get: (id: string) => drafts.get(id),
  subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
  set(id: string, value: Draft) {
    drafts.set(id, value);
    // Never evict a user's unapplied command to enforce a cache limit.
    if (drafts.size > 20) for (const [key, draft] of drafts) if (key !== id && draft.base === draft.value) { drafts.delete(key); break; }
    emit();
  },
  reconcile(id: string, base: string, shell: Draft['shell'], force = false) {
    const cached = drafts.get(id);
    const next: Draft = !force && cached && cached.base !== cached.value
      ? { ...cached, base, stale: Boolean(cached.stale || cached.base !== base) }
      : { base, value: base, shell };
    commandDrafts.set(id, next);
    return next;
  },
  clear: (id: string) => { drafts.delete(id); emit(); },
  hasPending: () => [...drafts.values()].some(draft => draft.base !== draft.value),
  pending: (id: string) => { const draft = drafts.get(id); return Boolean(draft && draft.base !== draft.value); },
};
