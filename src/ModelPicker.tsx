import { useEffect, useMemo, useRef, useState } from 'react';
import type { Model } from './types';
import UiIcon from './UiIcon';
import { useI18n } from './i18n-context';

const formatSize = (size: number) =>
  size >= 1073741824 ? `${(size / 1073741824).toFixed(2)} GB` : `${(size / 1048576).toFixed(1)} MB`;

const normalizePath = (p: string) => p.replace(/[\\/]+/g, '/').toLowerCase();

function displayModelName(model: Model) {
  let name = model.name;
  if (model.shardCount) {
    name = name.replace(/-\d{5}-of-\d{5}(?=\.gguf$)/i, '');
  }
  return name;
}

function parentFolder(filePath: string) {
  const parts = filePath.split(/[\\/]/).filter(Boolean);
  return parts.length >= 2 ? parts[parts.length - 2] : '';
}

function quantTone(quant?: string) {
  const q = (quant || '').toUpperCase();
  if (/^(F32|F16|BF16)$/.test(q)) return 'quant-fp';
  if (q.startsWith('Q8')) return 'quant-q8';
  if (q.startsWith('IQ') || q.startsWith('Q2') || q.startsWith('Q3')) return 'quant-low';
  return '';
}

export default function ModelPicker({
  models,
  value,
  onChange,
}: {
  models: Model[];
  value: string;
  onChange: (path: string) => void;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const rootRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  const normalizedValue = value ? normalizePath(value) : '';
  const selected = useMemo(
    () => (normalizedValue ? models.find((item) => normalizePath(item.path) === normalizedValue) : undefined),
    [models, normalizedValue],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return [...models]
      .filter(
        (item) =>
          !q ||
          `${item.name} ${parentFolder(item.path)} ${item.architecture || ''} ${item.quantization || ''}`
            .toLowerCase()
            .includes(q),
      )
      .sort(
        (a, b) =>
          Number(b.favorite) - Number(a.favorite) ||
          (b.lastUsed || 0) - (a.lastUsed || 0) ||
          a.name.localeCompare(b.name),
      );
  }, [models, query]);

  useEffect(() => {
    if (!open) return;
    searchRef.current?.focus();
    const onPointerDown = (event: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  return (
    <div className={`s-picker ${open ? 'open' : ''}`} ref={rootRef}>
      <button
        type="button"
        className="s-picker-trigger"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((prev) => !prev)}
      >
        <span className="s-picker-value">
          {selected ? (
            <>
              <span className="s-picker-option-name" title={selected.path}>
                {selected.favorite && (
                  <span className="s-model-star">
                    <UiIcon name="star-filled" size={13} />
                  </span>
                )}
                <span className="s-picker-name-text">{displayModelName(selected)}</span>
                {selected.quantization && <span className={`s-tag ${quantTone(selected.quantization)}`}>{selected.quantization}</span>}
              </span>
              <small className="s-picker-sub">
                {parentFolder(selected.path) ? `${parentFolder(selected.path)} · ` : ''}
                {selected.architecture || 'GGUF'} · {formatSize(selected.size)}
                {selected.shardCount ? ` · ${selected.shardCount}分片` : ''}
              </small>
            </>
          ) : value ? (
            <span className="s-picker-option-name" title={value}>
              <span className="s-picker-name-text">{value.split(/[\\/]/).pop() || value}</span>
            </span>
          ) : (
            <span className="s-picker-placeholder">{t.picker.placeholder}</span>
          )}
        </span>
        <UiIcon name="chevron" size={16} />
      </button>

      {open && (
        <div className="s-picker-popover" role="listbox" aria-label="选择主 GGUF 模型">
          <div className="s-picker-search">
            <input
              ref={searchRef}
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={t.picker.searchPlaceholder}
              aria-label={t.picker.searchPlaceholder}
            />
          </div>
          <div className="s-picker-list">
            {value && (
              <button
                type="button"
                className="s-picker-option s-picker-clear"
                onClick={() => {
                  onChange('');
                  setOpen(false);
                  setQuery('');
                }}
              >
                <span>{t.picker.clearSelection}</span>
              </button>
            )}
            {filtered.map((model) => {
              const isSelected = Boolean(normalizedValue && normalizePath(model.path) === normalizedValue);
              const folder = parentFolder(model.path);
              return (
                <button
                  key={model.path}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  className={`s-picker-option ${isSelected ? 'selected' : ''}`}
                  onClick={() => {
                    onChange(model.path);
                    setOpen(false);
                    setQuery('');
                  }}
                >
                  <span className="s-picker-option-name" title={model.path}>
                    {model.favorite && (
                      <span className="s-model-star">
                        <UiIcon name="star-filled" size={13} />
                      </span>
                    )}
                    <span className="s-picker-name-text">{displayModelName(model)}</span>
                    {model.quantization && <span className={`s-tag ${quantTone(model.quantization)}`}>{model.quantization}</span>}
                  </span>
                  <small className="s-picker-sub">
                    {folder ? `${folder} · ` : ''}
                    {model.architecture || 'GGUF'} · {formatSize(model.size)}
                    {model.parameterCount ? ` · ${model.parameterCount}B` : ''}
                    {model.shardCount ? ` · ${model.shardCount}分片` : ''}
                  </small>
                </button>
              );
            })}
            {!filtered.length && (
              <div className="s-picker-empty">
                {models.length ? t.picker.noMatch : t.picker.emptyLibrary}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
