import { useEffect, useState } from 'react';
import UiIcon from '../UiIcon';

export type CustomPrompt = { id: string; label: string; value: string };

const CUSTOM_PROMPTS_KEY = 'llamadeck-custom-prompts-v1';

export function loadCustomPrompts(): CustomPrompt[] {
  try {
    const raw = localStorage.getItem(CUSTOM_PROMPTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((p) => p && typeof p.id === 'string' && typeof p.label === 'string' && typeof p.value === 'string')
      : [];
  } catch {
    return [];
  }
}

export function saveCustomPrompts(items: CustomPrompt[]) {
  try {
    localStorage.setItem(CUSTOM_PROMPTS_KEY, JSON.stringify(items.slice(0, 40)));
  } catch {
    // ignore storage quota errors
  }
}

export default function PromptLibraryModal({
  open,
  prompts,
  currentSystemPrompt,
  onSaveList,
  onApply,
  onClose,
}: {
  open: boolean;
  prompts: CustomPrompt[];
  currentSystemPrompt: string;
  onSaveList: (next: CustomPrompt[]) => void;
  onApply: (value: string) => void;
  onClose: () => void;
}) {
  const [label, setLabel] = useState('');
  const [value, setValue] = useState('');

  useEffect(() => {
    if (!open) return;
    setLabel('');
    setValue(currentSystemPrompt);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, currentSystemPrompt, onClose]);

  if (!open) return null;

  const addPrompt = () => {
    const trimmedLabel = label.trim();
    const trimmedValue = value.trim();
    if (!trimmedLabel || !trimmedValue) return;
    const next = [{ id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, label: trimmedLabel, value: trimmedValue }, ...prompts];
    onSaveList(next);
    setLabel('');
    setValue('');
  };

  const removePrompt = (id: string) => {
    onSaveList(prompts.filter((p) => p.id !== id));
  };

  return (
    <div className="s-model-modal" role="dialog" aria-modal="true" aria-label="系统提示词库" onClick={onClose}>
      <section onClick={(e) => e.stopPropagation()}>
        <header>
          <div>
            <h2>系统提示词库</h2>
            <p>保存常用 System Prompt 模板，随时在对话测试台一键切换</p>
          </div>
          <button type="button" className="s-close" aria-label="关闭" onClick={onClose}>
            <UiIcon name="close" size={18} />
          </button>
        </header>

        <div className="s-prompt-lib-form">
          <input
            type="text"
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            placeholder="模板名称（例如：严格 JSON 提取、Rust 审校）"
          />
          <textarea
            rows={3}
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder="输入系统提示词内容…"
          />
          <div className="s-settings-buttons" style={{ justifyContent: 'flex-end' }}>
            <button type="button" className="primary" disabled={!label.trim() || !value.trim()} onClick={addPrompt}>
              <UiIcon name="plus" size={14} />
              保存到提示词库
            </button>
          </div>
        </div>

        <div className="s-prompt-lib-list">
          {prompts.length === 0 ? (
            <p className="s-muted">暂无自定义提示词，可在上方保存当前系统提示词或新建模板。</p>
          ) : (
            prompts.map((item) => (
              <div key={item.id} className="s-prompt-lib-item">
                <div>
                  <strong>{item.label}</strong>
                  <small>{item.value}</small>
                </div>
                <div className="s-settings-buttons">
                  <button
                    type="button"
                    onClick={() => {
                      onApply(item.value);
                      onClose();
                    }}
                  >
                    应用
                  </button>
                  <button type="button" className="danger" aria-label={`删除 ${item.label}`} onClick={() => removePrompt(item.id)}>
                    <UiIcon name="trash" size={13} />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </section>
    </div>
  );
}
