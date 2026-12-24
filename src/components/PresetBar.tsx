import { useEffect, useRef, useState } from 'react';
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
  const [menuOpen, setMenuOpen] = useState(false);
  const [menuQuery, setMenuQuery] = useState('');
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);
  const menuWrapRef = useRef<HTMLDivElement>(null);

  const hasActiveInList = presets.some((item) => item.id === preset.id);
  const displayPresets = (hasActiveInList ? presets : [...presets, preset])
    .slice()
    .sort((a, b) => Number(Boolean(b.id === preset.id ? preset.pinned : b.pinned)) - Number(Boolean(a.id === preset.id ? preset.pinned : a.pinned)));
  const isRunningThis = (state.status === 'ready' || state.status === 'starting') && state.preset?.id === preset.id;

  const updateScrollHints = () => {
    const el = listRef.current;
    if (!el) return;
    setCanScrollLeft(el.scrollLeft > 4);
    setCanScrollRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 4);
  };

  useEffect(() => {
    updateScrollHints();
    const el = listRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(updateScrollHints);
    ro.observe(el);
    return () => ro.disconnect();
  }, [displayPresets.length, preset.name]);

  useEffect(() => {
    const activeEl = listRef.current?.querySelector<HTMLElement>('.s-preset.active');
    if (activeEl && typeof activeEl.scrollIntoView === 'function') {
      activeEl.scrollIntoView({ behavior: 'smooth', inline: 'nearest', block: 'nearest' });
    }
  }, [preset.id]);

  useEffect(() => {
    if (!menuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (menuWrapRef.current && !menuWrapRef.current.contains(e.target as Node)) setMenuOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [menuOpen]);

  const scrollStrip = (delta: number) => {
    listRef.current?.scrollBy({ left: delta, behavior: 'smooth' });
  };

  const filteredMenuPresets = menuQuery.trim()
    ? displayPresets.filter((item) => {
        const name = item.id === preset.id ? preset.name : item.name;
        const model = (item.id === preset.id ? preset.modelPath : item.modelPath) || '';
        return `${name} ${model} ${item.port}`.toLowerCase().includes(menuQuery.trim().toLowerCase());
      })
    : displayPresets;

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

      {canScrollLeft && (
        <button type="button" className="s-preset-scroll-btn" title="向左滚动配置" aria-label="向左滚动配置" onClick={() => scrollStrip(-240)}>
          <UiIcon name="chevron" size={13} className="s-rot-90" />
        </button>
      )}

      <div
        ref={listRef}
        className="s-preset-list"
        role="tablist"
        aria-label={t.launch.presetName}
        onScroll={updateScrollHints}
        onWheel={(e) => {
          const el = listRef.current;
          if (!el || el.scrollWidth <= el.clientWidth) return;
          if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
            e.preventDefault();
            el.scrollLeft += e.deltaY;
            updateScrollHints();
          }
        }}
      >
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
                  title={isBroken ? `${displayName}（模型文件缺失，请重新选择）` : isActive ? `${displayName}（点击编辑名称）` : displayName}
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
                  {isBroken && <span className="s-preset-broken-dot" title="模型文件缺失" />}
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

      {canScrollRight && (
        <button type="button" className="s-preset-scroll-btn" title="向右滚动配置" aria-label="向右滚动配置" onClick={() => scrollStrip(240)}>
          <UiIcon name="chevron" size={13} className="s-rot-neg90" />
        </button>
      )}

      <div className="s-preset-rename" ref={menuWrapRef}>
        {displayPresets.length > 1 && (
          <div className="s-preset-switcher">
            <button
              type="button"
              className={`s-preset-all-btn ${menuOpen ? 'active' : ''}`}
              title={`全部配置（共 ${displayPresets.length} 个）`}
              aria-label={`全部配置（共 ${displayPresets.length} 个）`}
              aria-expanded={menuOpen}
              onClick={() => {
                setMenuOpen((v) => !v);
                setMenuQuery('');
              }}
            >
              <span>{displayPresets.length}</span>
              <UiIcon name="chevron" size={12} />
            </button>
            {menuOpen && (
              <div className="s-preset-popover" role="menu" aria-label="全部预设配置">
                {displayPresets.length >= 4 && (
                  <div className="s-preset-popover-search">
                    <UiIcon name="search" size={13} />
                    <input
                      type="text"
                      autoFocus
                      value={menuQuery}
                      placeholder="搜索配置名称或模型…"
                      onChange={(e) => setMenuQuery(e.target.value)}
                    />
                  </div>
                )}
                <div className="s-preset-popover-list">
                  {filteredMenuPresets.map((item) => {
                    const isActive = item.id === preset.id;
                    const name = isActive ? (preset.name || item.name) : item.name;
                    const isPinned = Boolean(isActive ? preset.pinned : item.pinned);
                    const isBroken = Boolean(brokenPresetIds?.has(item.id));
                    const isSaved = presets.some((p) => p.id === item.id);
                    const modelShort = item.launchMode === 'router'
                      ? `多模型路由 · :${item.port}`
                      : `${(item.modelPath?.split(/[\\/]/).pop() || '未选模型').replace(/\.gguf$/i, '')} · :${item.port}`;
                    return (
                      <div key={item.id} className={`s-preset-popover-item ${isActive ? 'active' : ''}`}>
                        <button
                          type="button"
                          className="s-preset-popover-select"
                          onClick={() => {
                            setEditingPresetId('');
                            if (!isActive) onSelectPreset(item);
                            setMenuOpen(false);
                          }}
                        >
                          <div className="s-preset-popover-title">
                            {isPinned && <UiIcon name="star-filled" size={11} className="s-preset-pin-icon" />}
                            {isBroken && <span className="s-preset-broken-dot" />}
                            <strong>{name}</strong>
                            {isActive && <UiIcon name="check" size={13} />}
                          </div>
                          <small title={modelShort}>{modelShort}</small>
                        </button>
                        {isSaved && (
                          <button
                            type="button"
                            className="s-preset-popover-del"
                            title={t.common.remove}
                            aria-label={`${t.common.remove} ${name}`}
                            onClick={() => onDelete(item)}
                          >
                            <UiIcon name="trash" size={12} />
                          </button>
                        )}
                      </div>
                    );
                  })}
                  {filteredMenuPresets.length === 0 && <div className="s-preset-popover-empty">未找到匹配的配置</div>}
                </div>
              </div>
            )}
          </div>
        )}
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
