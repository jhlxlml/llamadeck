import { useState } from 'react';
import type { Preset, ServerState } from '../types';
import UiIcon from '../UiIcon';
import { useI18n } from '../i18n-context';

export default function PresetBar({
  preset,
  presets,
  dirty,
  state,
  brokenPresetIds,
  onChange,
  onSelectPreset,
  onNew,
  onDuplicate,
  onOpenCommandImport,
  onDelete,
  onSave,
  onSaveAndRestart,
}: {
  preset: Preset;
  presets: Preset[];
  dirty: boolean;
  state: ServerState;
  brokenPresetIds?: Set<string>;
  onChange: (preset: Preset) => void;
  onSelectPreset: (preset: Preset) => void;
  onNew: () => void;
  onDuplicate: () => void;
  onOpenCommandImport: () => void;
  onDelete: (preset: Preset) => void;
  onSave: () => void;
  onSaveAndRestart?: () => void;
}) {
  const { t } = useI18n();
  const [editingPresetId, setEditingPresetId] = useState('');

  const hasActiveInList = presets.some((item) => item.id === preset.id);
  const displayPresets = (hasActiveInList ? presets : [...presets, preset])
    .slice()
    .sort((a, b) => Number(Boolean(b.id === preset.id ? preset.pinned : b.pinned)) - Number(Boolean(a.id === preset.id ? preset.pinned : a.pinned)));
  const isRunningThis = (state.status === 'ready' || state.status === 'starting') && state.preset?.id === preset.id;

  return (
    <div className="s-preset-bar">
      <div className="s-preset-actions">
        <button type="button" className="s-new-preset s-icon-btn-sm" title={t.launch.newPreset} aria-label={t.launch.newPreset} onClick={onNew}>
          <UiIcon name="plus" size={15} />
        </button>
        <button type="button" className="s-new-preset s-icon-btn-sm" title={t.launch.duplicatePreset} aria-label={t.launch.duplicatePreset} onClick={onDuplicate}>
          <UiIcon name="copy" size={14} />
        </button>
        <button type="button" className="s-new-preset s-icon-btn-sm" title={t.launch.fromCommand} aria-label={t.launch.fromCommand} onClick={onOpenCommandImport}>
          <UiIcon name="terminal" size={14} />
        </button>
      </div>
      <div className="s-preset-list" role="tablist" aria-label={t.launch.presetName}>
        {displayPresets.map((item) => {
          const isActive = item.id === preset.id;
          const isEditing = isActive && editingPresetId === item.id;
          const displayName = isActive ? (preset.name || item.name) : item.name;
          const isPinned = Boolean(isActive ? preset.pinned : item.pinned);
          const isSaved = presets.some((p) => p.id === item.id);
          const isBroken = Boolean(brokenPresetIds?.has(item.id));
          return (
            <div key={item.id} className={`s-preset ${isActive ? 'active' : ''} ${isEditing ? 'editing' : ''} ${isBroken ? 'broken' : ''}`}>
              {isEditing ? (
                <input
                  type="text"
                  className="s-preset-inline-input"
                  autoFocus
                  value={preset.name}
                  placeholder={t.launch.presetNamePlaceholder}
                  aria-label={t.launch.presetName}
                  onFocus={(event) => event.currentTarget.select()}
                  onChange={(event) => onChange({ ...preset, name: event.target.value })}
                  onBlur={() => setEditingPresetId('')}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') {
                      event.preventDefault();
                      setEditingPresetId('');
                      onSave();
                    } else if (event.key === 'Escape') {
                      event.preventDefault();
                      setEditingPresetId('');
                    }
                  }}
                />
              ) : (
                <button
                  type="button"
                  title={isBroken ? `${displayName}（引擎或模型文件缺失，请重新选择）` : isActive ? `${displayName}（点击编辑名称）` : displayName}
                  onClick={() => {
                    if (isActive) setEditingPresetId(item.id);
                    else {
                      setEditingPresetId('');
                      onSelectPreset(item);
                    }
                  }}
                  onDoubleClick={() => {
                    if (isActive) setEditingPresetId(item.id);
                  }}
                >
                  {isPinned && <span className="s-preset-pin-icon" title="已置顶"><UiIcon name="star-filled" size={11} /></span>}
                  {isBroken && <span className="s-preset-broken-dot" title="引擎或模型缺失" />}
                  <span className="s-preset-name">{displayName}</span>
                  {isActive && dirty && <span className="s-preset-dot" title="未保存修改" />}
                </button>
              )}
              {isActive && !isEditing && (
                <button
                  type="button"
                  className={`s-preset-remove ${isPinned ? 'is-pinned' : ''}`}
                  title={isPinned ? '取消置顶' : '置顶当前预设'}
                  aria-label={isPinned ? '取消置顶' : '置顶当前预设'}
                  onClick={() => onChange({ ...preset, pinned: !isPinned })}
                >
                  <UiIcon name={isPinned ? 'star-filled' : 'star'} size={12} />
                </button>
              )}
              {isSaved && (
                <button type="button" className="s-preset-remove" title={t.common.remove} aria-label={`${t.common.remove} ${item.name}`} onClick={() => onDelete(item)}>
                  <UiIcon name="close" size={13} />
                </button>
              )}
            </div>
          );
        })}
      </div>
      <div className="s-preset-rename">
        {dirty && onSaveAndRestart && isRunningThis && (
          <button
            type="button"
            className="primary s-preset-quick-save s-icon-btn-sm"
            title="保存并重启服务使修改生效"
            aria-label="保存并重启服务"
            onClick={onSaveAndRestart}
          >
            <UiIcon name="refresh" size={14} />
          </button>
        )}
        <button
          type="button"
          className={`s-preset-quick-save s-icon-btn-sm ${dirty ? 'primary' : ''}`}
          title={dirty ? t.launch.saveChanges : t.launch.saveCurrent}
          aria-label={dirty ? t.launch.saveChanges : t.launch.saveCurrent}
          onClick={onSave}
        >
          <UiIcon name="save" size={14} />
        </button>
      </div>
    </div>
  );
}
