import { useState } from 'react';
import UiIcon from '../UiIcon';

function cosineSimilarity(a: number[], b: number[]): number {
  if (!a.length || a.length !== b.length) return 0;
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i += 1) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  const denom = Math.sqrt(na) * Math.sqrt(nb);
  return denom > 0 ? dot / denom : 0;
}

export default function EmbedRerankPanel({
  modelName,
  instanceId,
  disabled,
}: {
  modelName: string;
  instanceId?: string;
  disabled?: boolean;
}) {
  const [mode, setMode] = useState<'embed' | 'rerank'>('embed');
  const [query, setQuery] = useState('如何降低大模型本地推理的显存占用？');
  const [docsText, setDocsText] = useState(
    '开启 Q8_0 或 Q4_0 KV 缓存量化并启用 Flash Attention 可大幅降低长上下文显存占用。\n今天天气晴朗，适合去公园散步。\n使用 GGUF Q4_K_M 量化模型可将 30B 模型权重压缩到约 17GB 显存以内。',
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<{
    elapsedMs: number;
    dim?: number;
    items: { index: number; text: string; score: number }[];
  } | null>(null);

  const runTest = async () => {
    const docs = docsText.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
    if (!query.trim() || !docs.length) return;
    setLoading(true);
    setError('');
    setResult(null);
    try {
      if (mode === 'embed') {
        if (typeof window.llama?.serverEmbeddings !== 'function') throw Error('当前环境不支持 Embedding 接口');
        const res = await window.llama.serverEmbeddings({ instanceId, model: modelName, input: [query.trim(), ...docs] });
        const qVec = res.vectors[0] || [];
        const items = docs
          .map((text, idx) => ({ index: idx, text, score: cosineSimilarity(qVec, res.vectors[idx + 1] || []) }))
          .sort((a, b) => b.score - a.score);
        setResult({ elapsedMs: res.elapsedMs, dim: res.dim, items });
      } else {
        if (typeof window.llama?.serverRerank !== 'function') throw Error('当前环境不支持 Rerank 接口');
        const res = await window.llama.serverRerank({ instanceId, model: modelName, query: query.trim(), documents: docs });
        const items = res.results
          .map((r) => ({ index: r.index, text: docs[r.index] || '', score: r.score }))
          .sort((a, b) => b.score - a.score);
        setResult({ elapsedMs: res.elapsedMs, items });
      }
    } catch (err) {
      setError(`${String(err)}（提示：请确保启动页「服务角色」已切换为对应 Embedding 或 Reranker 模式）`);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="s-embed-panel">
      <div className="s-section-heading">
        <div className="s-mode-switch" role="tablist" aria-label="向量与重排模式">
          <button type="button" role="tab" aria-selected={mode === 'embed'} className={mode === 'embed' ? 'active' : ''} onClick={() => setMode('embed')}>
            向量相似度 (/v1/embeddings)
          </button>
          <button type="button" role="tab" aria-selected={mode === 'rerank'} className={mode === 'rerank' ? 'active' : ''} onClick={() => setMode('rerank')}>
            文档重排 (/v1/rerank)
          </button>
        </div>
        <button type="button" className="primary" disabled={disabled || loading || !query.trim()} onClick={() => void runTest()}>
          <UiIcon name="play" size={13} />
          {loading ? '计算中…' : mode === 'embed' ? '计算余弦相似度' : '执行 Rerank 排序'}
        </button>
      </div>

      <div className="s-two">
        <label className="s-field">
          <span className="s-field-label"><span>查询语句 (Query)</span></span>
          <textarea rows={4} value={query} onChange={(e) => setQuery(e.target.value)} placeholder="输入查询语句…" />
        </label>
        <label className="s-field">
          <span className="s-field-label"><span>候选文档（每行一条）</span></span>
          <textarea rows={4} value={docsText} onChange={(e) => setDocsText(e.target.value)} placeholder="每行输入一条候选文本…" />
        </label>
      </div>

      {error && <p className="s-command-error">{error}</p>}

      {result && (
        <div className="s-eval-card">
          <div className="s-eval-head">
            <div className="s-eval-score">
              <UiIcon name="sparkles" size={14} />
              <strong>{mode === 'embed' ? '余弦相似度排序结果' : 'Rerank 相关性排序结果'}</strong>
              {result.dim ? <span className="s-tag accent">{result.dim} 维向量</span> : null}
              <small>耗时 {result.elapsedMs} ms</small>
            </div>
          </div>
          <div className="s-health-items">
            {result.items.map((item, rank) => (
              <div key={item.index} className="s-row">
                <span>
                  <b>#{rank + 1} · {item.text}</b>
                </span>
                <span className={`s-tag ${rank === 0 ? 'accent' : ''}`}>{item.score.toFixed(4)}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
