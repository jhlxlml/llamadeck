import { useEffect, useMemo, useRef, useState } from 'react';
import UiIcon, { type UiIconName } from './UiIcon';

export type PaletteAction = {
  id: string;
  group: string;
  label: string;
  hint?: string;
  icon: UiIconName;
  run: () => void;
};

export default function CommandPalette({
  open,
  actions,
  onClose,
}: {
  open: boolean;
  actions: PaletteAction[];
  onClose: () => void;
}) {
  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return actions.slice(0, 18);
    return actions
      .filter((item) => `${item.group} ${item.label} ${item.hint || ''}`.toLowerCase().includes(q))
      .slice(0, 18);
  }, [actions, query]);

  useEffect(() => {
    if (!open) {
      setQuery('');
      setSelectedIndex(0);
      return;
    }
    inputRef.current?.focus();
  }, [open]);

  useEffect(() => {
    setSelectedIndex(0);
  }, [query]);

  if (!open) return null;

  const execute = (action: PaletteAction | undefined) => {
    if (!action) return;
    onClose();
    action.run();
  };

  return (
    <div
      className="s-model-modal s-palette-overlay"
      role="dialog"
      aria-modal="true"
      aria-label="快捷命令面板"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section className="s-palette">
        <div className="s-palette-search">
          <UiIcon name="search" size={16} />
          <input
            ref={inputRef}
            type="text"
            value={query}
            placeholder="输入页面、预设、模型或操作…（↑↓ 选择，Enter 执行，Esc 关闭）"
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Escape') {
                event.preventDefault();
                onClose();
              } else if (event.key === 'ArrowDown') {
                event.preventDefault();
                setSelectedIndex((prev) => (filtered.length ? (prev + 1) % filtered.length : 0));
              } else if (event.key === 'ArrowUp') {
                event.preventDefault();
                setSelectedIndex((prev) => (filtered.length ? (prev - 1 + filtered.length) % filtered.length : 0));
              } else if (event.key === 'Enter') {
                event.preventDefault();
                execute(filtered[selectedIndex]);
              }
            }}
          />
          <kbd>ESC</kbd>
        </div>
        <div className="s-palette-list" role="listbox">
          {filtered.map((item, idx) => (
            <button
              key={item.id}
              type="button"
              role="option"
              aria-selected={idx === selectedIndex}
              className={`s-palette-item ${idx === selectedIndex ? 'active' : ''}`}
              onMouseEnter={() => setSelectedIndex(idx)}
              onClick={() => execute(item)}
            >
              <span className="s-palette-icon"><UiIcon name={item.icon} size={15} /></span>
              <span className="s-palette-label">{item.label}</span>
              {item.hint && <small className="s-palette-hint">{item.hint}</small>}
              <span className="s-palette-group">{item.group}</span>
            </button>
          ))}
          {!filtered.length && <div className="s-picker-empty">没有匹配的指令或模型。</div>}
        </div>
      </section>
    </div>
  );
}
