import { useEffect, useState, useSyncExternalStore } from 'react';
import { applyCommand, commandFor } from './command-model';
import type { Preset } from './types';
import UiIcon from './UiIcon';
import { commandDrafts } from './command-drafts';
import { confirmDialog } from './confirm-dialog';

export default function CommandSummary({ preset, executable = 'llama-server.exe', onApply }: { preset: Preset; executable?: string; onApply: (preset: Preset) => void }) {
  // Keep the summary compact and consistent with the familiar CLI format;
  // the actual server process still launches with the resolved absolute path.
  const displayExecutable = executable.split(/[\\/]/).pop() || 'llama-server.exe';
  const cachedDraft = useSyncExternalStore(commandDrafts.subscribe, () => commandDrafts.get(preset.id));
  const [command, setCommand] = useState('');
  const [shell, setShell] = useState<'cmd' | 'powershell'>(() => commandDrafts.get(preset.id)?.shell || 'cmd');
  const [error, setError] = useState('');
  const synchronize = (force = false) => {
    try {
      const base = commandFor(preset, shell, displayExecutable);
      const draft = commandDrafts.reconcile(preset.id, base, shell, force);
      setCommand(draft.value); setError('');
    }
    catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)); }
  };
  const refresh = async () => {
    if (
      commandDrafts.pending(preset.id) &&
      !(await confirmDialog({
        title: '恢复当前配置',
        message: '恢复当前配置会丢弃未应用的命令修改，确定继续吗？',
        confirmLabel: '放弃并恢复',
        danger: true,
      }))
    ) {
      return;
    }
    synchronize(true);
  };
  useEffect(() => synchronize(), [preset, shell, displayExecutable]);
  const apply = async () => {
    if (
      commandDrafts.get(preset.id)?.stale &&
      !(await confirmDialog({
        title: '应用完整命令',
        message: '上方配置已变更。应用命令会以汇总中的完整命令替换当前配置，确定继续吗？',
        confirmLabel: '替换并应用',
      }))
    ) {
      return;
    }
    try { const next = applyCommand(command, preset); commandFor(next); commandDrafts.clear(preset.id); onApply(next); setError(''); }
    catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)); }
  };
  return <section className="s-card s-command">
    <div className="s-command-title"><div><h2 className="s-section-title"><UiIcon name="terminal" />参数汇总</h2><p>可直接编辑或粘贴完整命令，应用后会同步上方配置。</p></div><div className="s-command-toolbar"><select aria-label="命令格式" value={shell} onChange={(event) => { if (commandDrafts.pending(preset.id)) { setError('切换命令格式前，请先识别并应用或恢复当前配置。'); return; } setShell(event.target.value as 'cmd' | 'powershell'); }}><option value="cmd">Windows CMD</option><option value="powershell">PowerShell</option></select><button onClick={() => navigator.clipboard.writeText(command)}><UiIcon name="copy" size={15} />复制</button></div></div>
    <textarea spellCheck={false} value={command} aria-invalid={Boolean(error)} onChange={(event) => { const value = event.target.value; setCommand(value); try { commandDrafts.set(preset.id, { base: commandFor(preset, shell, displayExecutable), value, shell, stale: commandDrafts.get(preset.id)?.stale }); } catch {} if (error) setError(''); }} />
    {cachedDraft && cachedDraft.base !== cachedDraft.value && <p className="s-command-error" role="status">命令有未应用修改，请先“识别并应用”后再启动。</p>}
    {cachedDraft?.stale && <p className="s-command-error" role="status">上方配置已变更；手动命令已保留，应用前请核对差异。</p>}
    {error && <p className="s-command-error" role="alert">{error}</p>}
    <div className="s-command-actions"><button onClick={refresh}>恢复当前配置</button><button className="primary" onClick={apply}>识别并应用</button></div>
  </section>;
}
