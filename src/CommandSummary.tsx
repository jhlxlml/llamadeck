import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { applyCommand, commandFor } from './command-model';
import type { Preset } from './types';
import UiIcon from './UiIcon';
import { commandDrafts } from './command-drafts';
import { confirmDialog } from './confirm-dialog';
import { useI18n } from './i18n-context';

export default function CommandSummary({ preset, executable = 'llama-server.exe', onApply }: { preset: Preset; executable?: string; onApply: (preset: Preset) => void }) {
  const { t } = useI18n();
  // Keep the summary compact and consistent with the familiar CLI format;
  // the actual server process still launches with the resolved absolute path.
  const displayExecutable = executable.split(/[\\/]/).pop() || 'llama-server.exe';
  const cachedDraft = useSyncExternalStore(commandDrafts.subscribe, () => commandDrafts.get(preset.id), () => commandDrafts.get(preset.id));
  const [command, setCommand] = useState('');
  const [shell, setShell] = useState<'cmd' | 'powershell'>(() => commandDrafts.get(preset.id)?.shell || 'cmd');
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.max(132, el.scrollHeight + 4)}px`;
  }, [command]);

  const switchShell = (next: 'cmd' | 'powershell') => {
    if (next === shell) return;
    if (commandDrafts.pending(preset.id)) {
      setError('切换命令格式前，请先识别并应用或恢复当前配置。');
      return;
    }
    setShell(next);
  };

  const copyCommand = async () => {
    try {
      await navigator.clipboard.writeText(command);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {}
  };

  const exportScript = () => {
    try {
      const fullCmd = commandFor(preset, shell, executable);
      const safeName = (preset.name || 'llamadeck').replace(/[\\/:*?"<>|\s]+/g, '-').slice(0, 40) || 'llamadeck';
      const content =
        shell === 'cmd'
          ? `@echo off\r\nchcp 65001 >nul\r\ntitle LlamaDeck - ${preset.name || 'Server'}\r\n${fullCmd}\r\npause\r\n`
          : `# LlamaDeck - ${preset.name || 'Server'}\r\n$OutputEncoding = [Console]::OutputEncoding = [System.Text.UTF8Encoding]::new()\r\n${fullCmd}\r\n`;
      const ext = shell === 'cmd' ? 'bat' : 'ps1';
      const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `start-${safeName}.${ext}`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    }
  };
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
    <div className="s-command-title">
      <div><h2 className="s-section-title"><UiIcon name="terminal" />{t.command.title}</h2><p>{t.command.subtitle}</p></div>
      <div className="s-command-toolbar">
        <div className="s-mode-switch" role="tablist" aria-label="Shell">
          <button type="button" role="tab" aria-selected={shell === 'cmd'} className={shell === 'cmd' ? 'active' : ''} onClick={() => switchShell('cmd')}>CMD</button>
          <button type="button" role="tab" aria-selected={shell === 'powershell'} className={shell === 'powershell' ? 'active' : ''} onClick={() => switchShell('powershell')}>PowerShell</button>
        </div>
        <button type="button" className={`s-icon-btn-sm ${copied ? 'is-copied' : ''}`} title={copied ? '已复制' : t.common.copy} aria-label={t.common.copy} onClick={() => void copyCommand()}>
          <UiIcon name={copied ? 'check' : 'copy'} size={14} />
        </button>
        <button type="button" className="s-icon-btn-sm" title={`导出独立启动脚本 (.${shell === 'cmd' ? 'bat' : 'ps1'})`} aria-label="导出独立启动脚本" onClick={exportScript}>
          <UiIcon name="download" size={14} />
        </button>
      </div>
    </div>
    <textarea ref={textareaRef} rows={Math.max(5, command.split(/\r?\n/).length + 1)} spellCheck={false} value={command} aria-invalid={Boolean(error)} onChange={(event) => { const value = event.target.value; setCommand(value); try { commandDrafts.set(preset.id, { base: commandFor(preset, shell, displayExecutable), value, shell, stale: commandDrafts.get(preset.id)?.stale }); } catch {} if (error) setError(''); }} />
    {cachedDraft && cachedDraft.base !== cachedDraft.value && <p className="s-command-error" role="status">{t.command.pendingNotice}</p>}
    {cachedDraft?.stale && <p className="s-command-error" role="status">{t.command.staleNotice}</p>}
    {error && <p className="s-command-error" role="alert">{error}</p>}
    <div className="s-command-actions"><button onClick={refresh}>{t.command.restore}</button><button className="primary" onClick={apply}>{t.command.apply}</button></div>
  </section>;
}
