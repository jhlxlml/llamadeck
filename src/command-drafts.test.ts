import { afterEach, describe, expect, it, vi } from 'vitest';
import { commandDrafts } from './command-drafts';
import { officialViews } from './official-view-state';
afterEach(() => { for (const id of ['draft-test', 'other-test']) { commandDrafts.clear(id); officialViews.clear(id); } });
describe('session drafts and official parameter view', () => {
  it('preserves an unapplied command when its form changes and flags it as stale', () => {
    commandDrafts.set('draft-test', { base: 'old', value: 'hand-edited', shell: 'cmd' });
    expect(commandDrafts.reconcile('draft-test', 'new', 'cmd')).toEqual({ base: 'new', value: 'hand-edited', shell: 'cmd', stale: true });
    expect(commandDrafts.pending('draft-test')).toBe(true);
    expect(commandDrafts.reconcile('draft-test', 'new', 'cmd', true).value).toBe('new');
    expect(commandDrafts.pending('draft-test')).toBe(false);
  });
  it('notifies subscriptions and removes them during unmount', () => {
    const callback = vi.fn(), unsubscribe = commandDrafts.subscribe(callback);
    commandDrafts.set('draft-test', { base: 'a', value: 'b', shell: 'powershell' });
    expect(commandDrafts.hasPending()).toBe(true); expect(callback).toHaveBeenCalledOnce();
    unsubscribe(); commandDrafts.clear('draft-test'); expect(callback).toHaveBeenCalledOnce();
  });
  it('keeps expansion and filters separate for each preset across remounts', () => {
    officialViews.update('draft-test', { open: true, query: 'cache', showAll: true });
    expect(officialViews.get('other-test').open).toBe(false);
    expect(officialViews.get('draft-test')).toEqual({ open: true, query: 'cache', showAll: true });
    expect(officialViews.get('draft-test')).toBe(officialViews.get('draft-test'));
  });
});
