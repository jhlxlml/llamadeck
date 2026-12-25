import { useEffect, useState } from 'react';
import UiIcon from '../UiIcon';
import {
  clearEvalHistory,
  deleteEvalHistory,
  type CustomEvalCase,
  type CustomEvalRule,
  type EvalSuiteReport,
} from '../utils/eval-suite';
import { toastStore } from '../toast-store';

export default function EvalSuiteModal({
  open,
  initialTab = 'cases',
  customCases,
  history,
  running,
  onSaveCases,
  onDeleteHistory,
  onSelectHistory,
  onClearHistory,
  onRun,
  onClose,
}: {
  open: boolean;
  initialTab?: 'cases' | 'history';
  customCases: CustomEvalCase[];
  history: EvalSuiteReport[];
  running: boolean;
  onSaveCases: (next: CustomEvalCase[]) => void;
  onDeleteHistory?: (next: EvalSuiteReport[]) => void;
  onSelectHistory?: (report: EvalSuiteReport) => void;
  onClearHistory: () => void;
  onRun: (includeBuiltin: boolean) => void;
  onClose: () => void;
}) {
  const [tab, setTab] = useState<'cases' | 'history'>(initialTab);
  const [expandedId, setExpandedId] = useState<string>('');

  useEffect(() => {
    if (open) setTab(initialTab);
  }, [open, initialTab]);
  const [title, setTitle] = useState('');
  const [dimension, setDimension] = useState('自定义');
  const [prompt, setPrompt] = useState('');
  const [rule, setRule] = useState<CustomEvalRule>('contains');
  const [expected, setExpected] = useState('');
  const [includeBuiltin, setIncludeBuiltin] = useState(true);

  if (!open) return null;

  const addCase = () => {
    if (!title.trim() || !prompt.trim()) return;
    const item: CustomEvalCase = {
      id: crypto.randomUUID(),
      dimension: dimension.trim() || '自定义',
      title: title.trim(),
      prompt: prompt.trim(),
      rule,
      expected: expected.trim(),
    };
    onSaveCases([...customCases, item]);
    setTitle('');
    setPrompt('');
    setExpected('');
    toastStore.push(`已添加自定义测题：${item.title}`, 'success');
  };

  const copyCompareTable = async () => {
    if (!history.length) return;
    const md = [
      '### LlamaDeck 模型能力评测横向对比',
      '',
      '| 模型 | 通过率 | 得分 | 平均 TTFT | 平均速度 | 时间 |',
      '| --- | --- | --- | --- | --- | --- |',
      ...history.map(
        (h) =>
          `| ${h.model} | ${h.passed}/${h.total} | ${h.score} | ${h.avgTtftMs} ms | ${h.avgTps} tok/s | ${h.createdAt ? new Date(h.createdAt).toLocaleString() : '—'} |`,
      ),
    ].join('\n');
    try {
      await navigator.clipboard.writeText(md);
      toastStore.push('已复制横向评测对比表（Markdown）。', 'success');
    } catch {
      toastStore.push('复制失败，请检查剪贴板权限。', 'error');
    }
  };

  return (
    <div className="s-model-modal" role="dialog" aria-modal="true" aria-label="自定义评测集与对比" onClick={onClose}>
      <section className="s-hot-prompts-modal" onClick={(e) => e.stopPropagation()}>
        <header>
          <div>
            <h2>评测题集与横向对比</h2>
            <p>自定义垂直场景测题并自动判分，或横向对比不同量化版本的评测得分与速度</p>
          </div>
          <button type="button" className="s-close" aria-label="关闭" onClick={onClose}>
            <UiIcon name="close" size={18} />
          </button>
        </header>

        <div className="s-connect-tabs" role="tablist">
          <button type="button" role="tab" aria-selected={tab === 'cases'} className={`s-kind-pill ${tab === 'cases' ? 'active' : ''}`} onClick={() => setTab('cases')}>
            自定义测题 ({customCases.length})
          </button>
          <button type="button" role="tab" aria-selected={tab === 'history'} className={`s-kind-pill ${tab === 'history' ? 'active' : ''}`} onClick={() => setTab('history')}>
            历史对比 ({history.length})
          </button>
        </div>

        {tab === 'cases' ? (
          <>
            <div className="s-prompt-lib-form">
              <div className="s-two">
                <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="测题标题（如：SQL 语法生成）" />
                <input value={dimension} onChange={(e) => setDimension(e.target.value)} placeholder="维度（如：编码 / 翻译）" />
              </div>
              <textarea rows={2} value={prompt} onChange={(e) => setPrompt(e.target.value)} placeholder="输入发送给模型的测试题提示词…" />
              <div className="s-two">
                <select value={rule} onChange={(e) => setRule(e.target.value as CustomEvalRule)} aria-label="判分规则">
                  <option value="contains">包含关键词</option>
                  <option value="regex">正则匹配</option>
                  <option value="json">合法 JSON（可填必填字段）</option>
                </select>
                <input
                  value={expected}
                  onChange={(e) => setExpected(e.target.value)}
                  placeholder={rule === 'json' ? '可选必填字段，逗号分隔' : rule === 'regex' ? '正则表达式，如 \\b42\\b' : '期望包含的关键词'}
                />
              </div>
              <div className="s-modal-footer">
                <button type="button" disabled={!title.trim() || !prompt.trim()} onClick={addCase}>
                  <UiIcon name="plus" size={13} />
                  添加测题
                </button>
              </div>
            </div>

            <div className="s-prompt-lib-list">
              {customCases.length === 0 ? (
                <p className="s-directory-empty">尚未添加自定义测题，点击下方可直接运行内置 4 维能力评测。</p>
              ) : (
                customCases.map((item) => (
                  <div key={item.id} className="s-prompt-lib-item">
                    <div className="s-setting-row-text">
                      <strong>{item.dimension} · {item.title}</strong>
                      <small>{item.prompt}</small>
                      <small>规则：{item.rule === 'contains' ? `包含「${item.expected}」` : item.rule === 'regex' ? `正则 /${item.expected}/i` : `合法 JSON${item.expected ? ` (${item.expected})` : ''}`}</small>
                    </div>
                    <button
                      type="button"
                      className="s-icon-btn-sm"
                      title="删除测题"
                      aria-label={`删除 ${item.title}`}
                      onClick={() => onSaveCases(customCases.filter((c) => c.id !== item.id))}
                    >
                      <UiIcon name="trash" size={13} />
                    </button>
                  </div>
                ))
              )}
            </div>

            <div className="s-modal-footer">
              <label className="s-check" style={{ marginRight: 'auto' }}>
                <input type="checkbox" checked={includeBuiltin} onChange={(e) => setIncludeBuiltin(e.target.checked)} />
                <span>同时运行内置 4 维测题</span>
              </label>
              <button
                type="button"
                className="primary"
                disabled={running || (!includeBuiltin && customCases.length === 0)}
                onClick={() => {
                  onClose();
                  onRun(includeBuiltin);
                }}
              >
                <UiIcon name="play" size={13} />
                运行评测（{(includeBuiltin ? 4 : 0) + customCases.length} 题）
              </button>
            </div>
          </>
        ) : (
          <>
            {history.length === 0 ? (
              <p className="s-directory-empty">暂无历史评测记录，运行能力评测后会自动记录在此方便跨模型对比。</p>
            ) : (
              <div className="s-md-table-wrap">
                <table className="s-md-table">
                  <thead>
                    <tr>
                      <th>时间</th>
                      <th>模型</th>
                      <th>通过率</th>
                      <th>得分</th>
                      <th>TTFT / 速度</th>
                      <th>操作</th>
                    </tr>
                  </thead>
                  <tbody>
                    {history.map((h, idx) => {
                      const rowId = h.id || String(idx);
                      const isExpanded = expandedId === rowId;
                      return (
                        <tr key={rowId}>
                          <td>{h.createdAt ? new Date(h.createdAt).toLocaleString() : '—'}</td>
                          <td title={h.model}>{(h.model.split(/[\\/]/).pop() || h.model).replace(/\.gguf$/i, '')}</td>
                          <td>{h.passed}/{h.total}</td>
                          <td><strong>{h.score}</strong></td>
                          <td>{h.avgTtftMs} ms · {h.avgTps} tok/s</td>
                          <td>
                            <div className="s-settings-buttons">
                              {h.results?.length > 0 && (
                                <button
                                  type="button"
                                  className="s-icon-btn-sm"
                                  title={isExpanded ? '收起详情' : '查看逐题详情'}
                                  aria-label={isExpanded ? '收起详情' : '查看逐题详情'}
                                  onClick={() => setExpandedId(isExpanded ? '' : rowId)}
                                >
                                  <UiIcon name={isExpanded ? 'eye-off' : 'eye'} size={12} />
                                </button>
                              )}
                              {onSelectHistory && (
                                <button
                                  type="button"
                                  className="s-icon-btn-sm"
                                  title="在测试台主界面打开此报告"
                                  aria-label="在主界面打开报告"
                                  onClick={() => {
                                    onSelectHistory(h);
                                    onClose();
                                  }}
                                >
                                  <UiIcon name="external" size={12} />
                                </button>
                              )}
                              {h.id && onDeleteHistory && (
                                <button
                                  type="button"
                                  className="s-icon-btn-sm"
                                  title="删除此条评测记录"
                                  aria-label={`删除 ${h.model} 评测记录`}
                                  onClick={() => {
                                    const next = deleteEvalHistory(h.id!);
                                    onDeleteHistory(next);
                                    if (expandedId === rowId) setExpandedId('');
                                    toastStore.push('已删除该条评测记录。', 'info');
                                  }}
                                >
                                  <UiIcon name="trash" size={12} />
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
            {expandedId && (() => {
              const target = history.find((h, idx) => (h.id || String(idx)) === expandedId);
              if (!target?.results?.length) return null;
              return (
                <div className="s-eval-grid">
                  {target.results.map((r) => (
                    <div key={r.id} className={`s-eval-item ${r.pass ? 'pass' : 'fail'}`}>
                      <div className="s-eval-item-top">
                        <span>{r.dimension} · {r.title}</span>
                        <strong>{r.pass ? '通过' : '未通过'}</strong>
                      </div>
                      <small title={r.answer}>{r.detail}（{r.ttftMs}ms · {r.tps} tok/s）</small>
                    </div>
                  ))}
                </div>
              );
            })()}
            {history.length > 0 && (
              <div className="s-modal-footer">
                <button type="button" onClick={() => void copyCompareTable()}>
                  <UiIcon name="copy" size={13} />
                  复制对比表
                </button>
                <button
                  type="button"
                  className="danger"
                  onClick={() => {
                    clearEvalHistory();
                    onClearHistory();
                    toastStore.push('已清空历史评测对比记录。', 'info');
                  }}
                >
                  清空历史
                </button>
              </div>
            )}
          </>
        )}
      </section>
    </div>
  );
}
