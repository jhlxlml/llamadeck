import { useState } from 'react';
import type { Preset } from '../types';
import UiIcon from '../UiIcon';
import { applyCommand } from '../command-model';
import { useI18n } from '../i18n-context';

export default function ImportCommandModal({
  open,
  basePreset,
  onClose,
  onCreate,
}: {
  open: boolean;
  basePreset: Preset;
  onClose: () => void;
  onCreate: (next: Preset) => void;
}) {
  const { t } = useI18n();
  const [cmdText, setCmdText] = useState('');
  const [cmdName, setCmdName] = useState('');
  const [cmdError, setCmdError] = useState('');

  if (!open) return null;

  const submit = () => {
    const raw = cmdText.trim();
    if (!raw) {
      setCmdError('请粘贴完整的 llama-server 命令。');
      return;
    }
    try {
      const parsed = applyCommand(raw, { ...basePreset, id: crypto.randomUUID(), name: cmdName.trim() || '命令导入配置' });
      const derivedName =
        cmdName.trim() ||
        parsed.modelPath?.split(/[\\/]/).pop()?.replace(/\.gguf$/i, '') ||
        (parsed.launchMode === 'router' ? '多模型路由配置' : '命令导入配置');
      const next: Preset = { ...parsed, id: crypto.randomUUID(), name: derivedName };
      onCreate(next);
      setCmdText('');
      setCmdName('');
      setCmdError('');
      onClose();
    } catch (err) {
      setCmdError(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <div className="s-model-modal" role="dialog" aria-modal="true" aria-label={t.launch.fromCommand} onClick={onClose}>
      <section className="s-shortcuts-modal" onClick={(e) => e.stopPropagation()}>
        <header>
          <div>
            <h2>{t.launch.fromCommandTitle}</h2>
            <p>{t.launch.fromCommandDesc}</p>
          </div>
          <button type="button" className="s-close" aria-label={t.common.cancel} onClick={onClose}>
            <UiIcon name="close" size={18} />
          </button>
        </header>
        <label className="s-field">
          <span className="s-field-label"><span>{t.launch.presetName}</span></span>
          <input type="text" value={cmdName} placeholder={t.launch.presetNamePlaceholder} onChange={(e) => setCmdName(e.target.value)} />
        </label>
        <label className="s-field">
          <span className="s-field-label"><span>llama-server CLI</span></span>
          <textarea
            rows={5}
            spellCheck={false}
            value={cmdText}
            placeholder={t.launch.fromCommandPlaceholder}
            onChange={(e) => {
              setCmdText(e.target.value);
              if (cmdError) setCmdError('');
            }}
          />
        </label>
        {cmdError && <small className="s-command-error">{cmdError}</small>}
        <div className="s-command-actions">
          <button type="button" onClick={onClose}>{t.common.cancel}</button>
          <button type="button" className="primary" onClick={submit}>{t.launch.createPresetBtn}</button>
        </div>
      </section>
    </div>
  );
}
