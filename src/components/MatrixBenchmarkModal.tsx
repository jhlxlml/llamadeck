import { useRef, useState } from 'react';
import type { Engine, Model, Preset } from '../types';
import UiIcon from '../UiIcon';
import { appendEvalHistory, EVAL_CASES, type EvalCaseResult } from '../utils/eval-suite';
import { toastStore } from '../toast-store';

type MatrixRow = {
  modelPath: string;
  modelName: string;
  quant: string;
  sizeGB: string;
  status: 'pending' | 'starting' | 'testing' | 'done' | 'error';
  avgTtftMs?: number;
  avgTps?: number;
  evalScore?: number;
  evalPassed?: string;
  peakVramGB?: number;
  gpuTempC?: number;
  error?: string;
};

const SPEED_PROMPTS = [
  '请用简洁的中文分 5 点说明大语言模型 KV Cache 量化的原理与优缺点。',
  'Write a concise TypeScript function that performs binary search on a sorted number array and explain its time complexity.',
];

export default function MatrixBenchmarkModal({
  open,
  models,
  activeEngine,
  basePreset,
  onClose,
}: {
  open: boolean;
  models: Model[];
  activeEngine?: Engine;
  basePreset?: Preset;
  onClose: () => void;
}) {
  const primaryModels = models.filter((m) => (!m.kind || m.kind === 'model') && !(m.missingShards?.length));
  const [selectedPaths, setSelectedPaths] = useState<string[]>([]);
  const [ctxSize, setCtxSize] = useState(32768);
  const [runSpeed, setRunSpeed] = useState(true);
  const [runEval, setRunEval] = useState(true);
  const [running, setRunning] = useState(false);
  const [rows, setRows] = useState<MatrixRow[]>([]);
  const [progressText, setProgressText] = useState('');
  const cancelRef = useRef(false);

  if (!open) return null;

  const toggleSelect = (p: string) => {
    setSelectedPaths((prev) => (prev.includes(p) ? prev.filter((x) => x !== p) : prev.length < 6 ? [...prev, p] : prev));
  };

  const runSingleChat = (modelLabel: string, prompt: string, maxTokens: number) =>
    new Promise<{ text: string; ttftMs: number; tps: number; elapsedMs: number } | null>((resolve) => {
      if (cancelRef.current || typeof window.llama?.chatStart !== 'function' || typeof window.llama?.onChatEvent !== 'function') {
        resolve(null);
        return;
      }
      const reqId = crypto.randomUUID();
      let acc = '';
      const unsub = window.llama.onChatEvent((ev) => {
        if (ev.id !== reqId) return;
        if (ev.type === 'delta' && ev.content) acc += ev.content;
        else if (ev.type === 'done') {
          unsub();
          resolve({ text: acc.trim(), ttftMs: ev.ttftMs || 0, tps: ev.tps || 0, elapsedMs: ev.elapsedMs || 0 });
        } else if (ev.type === 'error') {
          unsub();
          resolve(null);
        }
      });
      void window.llama.chatStart({
        id: reqId,
        model: modelLabel,
        messages: [{ role: 'user', content: prompt }],
        temperature: 0.2,
        maxTokens,
      }).catch(() => {
        unsub();
        resolve(null);
      });
    });

  const waitServerReady = (timeoutMs = 120000) =>
    new Promise<boolean>((resolve) => {
      let settled = false;
      const timer = window.setTimeout(() => {
        if (!settled) { settled = true; unsub(); resolve(false); }
      }, timeoutMs);
      const unsub = window.llama.onState((st) => {
        if (settled) return;
        if (st.status === 'ready') {
          settled = true;
          window.clearTimeout(timer);
          unsub();
          resolve(true);
        } else if (st.status === 'failed' || st.status === 'stopped') {
          settled = true;
          window.clearTimeout(timer);
          unsub();
          resolve(false);
        }
      });
    });

  const startMatrix = async () => {
    if (!activeEngine?.valid) {
      toastStore.push('请先在设置页配置并启用有效的 llama.cpp 引擎。', 'error');
      return;
    }
    const picked = primaryModels.filter((m) => selectedPaths.includes(m.path));
    if (!picked.length) return;
    cancelRef.current = false;
    setRunning(true);
    const initial: MatrixRow[] = picked.map((m) => ({
      modelPath: m.path,
      modelName: m.name.replace(/\.gguf$/i, ''),
      quant: m.quantization || '—',
      sizeGB: (m.size / 1073741824).toFixed(1),
      status: 'pending',
    }));
    setRows(initial);

    const updateRow = (path: string, patch: Partial<MatrixRow>) => {
      setRows((prev) => prev.map((r) => (r.modelPath === path ? { ...r, ...patch } : r)));
    };

    try {
      await window.llama.stopServer().catch(() => {});
      for (let i = 0; i < picked.length; i += 1) {
        if (cancelRef.current) break;
        const m = picked[i];
        const shortName = m.name.replace(/\.gguf$/i, '');
        setProgressText(`(${i + 1}/${picked.length}) 正在启动 ${shortName}…`);
        updateRow(m.path, { status: 'starting' });

        const matrixPreset: Preset = {
          ...(basePreset || {
            id: 'matrix-temp',
            name: shortName,
            modelPath: m.path,
            loraPaths: [],
            host: '127.0.0.1',
            port: 8080,
            apiKey: '',
            contextSize: ctxSize,
            gpuLayers: -1,
            parallel: 1,
            temperature: 0.2,
            extraArgs: '',
            officialArgs: {},
          }),
          id: `matrix-${i}`,
          name: shortName,
          launchMode: 'single',
          serviceRole: 'chat',
          modelPath: m.path,
          contextSize: ctxSize,
        };

        const readyPromise = waitServerReady(120000);
        try {
          await window.llama.startServer({ preset: matrixPreset, engine: activeEngine });
        } catch (err) {
          updateRow(m.path, { status: 'error', error: String(err) });
          continue;
        }
        const ok = await readyPromise;
        if (!ok || cancelRef.current) {
          updateRow(m.path, { status: 'error', error: cancelRef.current ? '已中止' : '服务启动失败或超时' });
          await window.llama.stopServer().catch(() => {});
          continue;
        }

        updateRow(m.path, { status: 'testing' });
        let avgTtftMs = 0;
        let avgTps = 0;
        const speedRuns: { ttftMs: number; tps: number; elapsedMs: number }[] = [];

        if (runSpeed) {
          for (let r = 0; r < SPEED_PROMPTS.length; r += 1) {
            if (cancelRef.current) break;
            setProgressText(`(${i + 1}/${picked.length}) ${shortName} · 吞吐测速 ${r + 1}/${SPEED_PROMPTS.length}…`);
            const res = await runSingleChat(shortName, SPEED_PROMPTS[r], 512);
            if (res) speedRuns.push(res);
          }
          if (speedRuns.length) {
            avgTtftMs = Math.round(speedRuns.reduce((s, x) => s + x.ttftMs, 0) / speedRuns.length);
            avgTps = Number((speedRuns.reduce((s, x) => s + x.tps, 0) / speedRuns.length).toFixed(1));
            await window.llama.saveBenchmark?.({
              id: crypto.randomUUID(),
              createdAt: new Date().toISOString(),
              model: shortName,
              rounds: speedRuns.length,
              avgTtftMs,
              avgTps,
              totalElapsedSec: Number((speedRuns.reduce((s, x) => s + x.elapsedMs, 0) / 1000).toFixed(2)),
              contextSize: ctxSize,
              gpuLayers: matrixPreset.gpuLayers,
            });
          }
        }

        let evalScore: number | undefined;
        let evalPassed: string | undefined;
        if (runEval && !cancelRef.current) {
          const evalResults: EvalCaseResult[] = [];
          for (let e = 0; e < EVAL_CASES.length; e += 1) {
            if (cancelRef.current) break;
            const c = EVAL_CASES[e];
            setProgressText(`(${i + 1}/${picked.length}) ${shortName} · 能力评测 ${e + 1}/${EVAL_CASES.length} (${c.title})…`);
            const res = await runSingleChat(shortName, c.prompt, 4096);
            if (!res) continue;
            const graded = res.text ? c.grade(res.text) : { pass: false, detail: '无正文输出' };
            evalResults.push({
              id: c.id,
              dimension: c.dimension,
              title: c.title,
              pass: graded.pass,
              detail: graded.detail,
              answer: res.text,
              ttftMs: res.ttftMs,
              tps: res.tps,
            });
          }
          if (evalResults.length) {
            const passed = evalResults.filter((x) => x.pass).length;
            evalScore = Math.round((passed / evalResults.length) * 100);
            evalPassed = `${passed}/${evalResults.length}`;
            const eTtft = Math.round(evalResults.reduce((s, x) => s + x.ttftMs, 0) / evalResults.length);
            const eTps = Number((evalResults.reduce((s, x) => s + x.tps, 0) / evalResults.length).toFixed(1));
            if (!avgTps) { avgTtftMs = eTtft; avgTps = eTps; }
            appendEvalHistory({
              model: shortName,
              passed,
              total: evalResults.length,
              score: evalScore,
              avgTtftMs: eTtft,
              avgTps: eTps,
              results: evalResults,
            });
          }
        }

        let peakVramGB: number | undefined;
        let gpuTempC: number | undefined;
        try {
          const hw = await window.llama.systemMonitor?.();
          const g0 = hw?.gpus?.[0];
          if (g0 && g0.memUsedMB > 0) peakVramGB = Number((g0.memUsedMB / 1024).toFixed(1));
          if (g0 && g0.tempC != null) gpuTempC = Math.round(g0.tempC);
        } catch {}

        updateRow(m.path, { status: 'done', avgTtftMs, avgTps, evalScore, evalPassed, peakVramGB, gpuTempC });
        await window.llama.stopServer().catch(() => {});
      }
      setProgressText(cancelRef.current ? '矩阵压测已中止' : '全部模型矩阵压测已完成！');
    } finally {
      setRunning(false);
    }
  };

  const abortMatrix = async () => {
    cancelRef.current = true;
    await window.llama.chatAbort?.().catch(() => {});
    await window.llama.stopServer().catch(() => {});
  };

  const copyMarkdown = async () => {
    const md = [
      `### LlamaDeck 多模型矩阵压测对比（ctx=${ctxSize}）`,
      '',
      '| 模型 | 量化 | 大小 | 平均 TTFT | 吞吐速度 | 能力评测 | 显存占用 | GPU 温度 |',
      '| --- | --- | --- | --- | --- | --- | --- | --- |',
      ...rows.map(
        (r) =>
          `| ${r.modelName} | ${r.quant} | ${r.sizeGB} GB | ${r.avgTtftMs ?? '—'} ms | ${r.avgTps ?? '—'} tok/s | ${r.evalScore !== undefined ? `${r.evalScore}分 (${r.evalPassed})` : '—'} | ${r.peakVramGB ? `${r.peakVramGB} GB` : '—'} | ${r.gpuTempC !== undefined ? `${r.gpuTempC}°C` : '—'} |`,
      ),
    ].join('\n');
    try {
      await navigator.clipboard.writeText(md);
      toastStore.push('已复制矩阵压测对比表（Markdown）。', 'success');
    } catch {}
  };

  return (
    <div className="s-model-modal" role="dialog" aria-modal="true" aria-label="多模型全自动矩阵压测" onClick={running ? undefined : onClose}>
      <section className="s-downloader" onClick={(e) => e.stopPropagation()}>
        <header>
          <div>
            <h2>多模型全自动矩阵压测</h2>
            <p>勾选 2–6 个模型，自动串行启服 → 吞吐测速 + 能力评测 → 记录显存与温度 → 生成横向对比矩阵</p>
          </div>
          <button type="button" className="s-close" aria-label="关闭" disabled={running} onClick={onClose}>
            <UiIcon name="close" size={18} />
          </button>
        </header>

        <div className="s-section-heading">
          <div className="s-settings-buttons">
            <label className="s-check">
              <input type="checkbox" checked={runSpeed} disabled={running} onChange={(e) => setRunSpeed(e.target.checked)} />
              <span>吞吐测速 (2 轮)</span>
            </label>
            <label className="s-check">
              <input type="checkbox" checked={runEval} disabled={running} onChange={(e) => setRunEval(e.target.checked)} />
              <span>4 维能力评测</span>
            </label>
            <select value={ctxSize} disabled={running} onChange={(e) => setCtxSize(Number(e.target.value))} aria-label="压测上下文">
              <option value={32768}>ctx 32K</option>
              <option value={65536}>ctx 64K</option>
              <option value={131072}>ctx 128K</option>
            </select>
          </div>
          <div className="s-settings-buttons">
            {running ? (
              <button type="button" className="danger" onClick={() => void abortMatrix()}>
                <UiIcon name="stop" size={13} />
                中止压测
              </button>
            ) : (
              <button
                type="button"
                className="primary"
                disabled={selectedPaths.length < 1 || (!runSpeed && !runEval)}
                onClick={() => void startMatrix()}
              >
                <UiIcon name="play" size={13} />
                开始矩阵压测 ({selectedPaths.length})
              </button>
            )}
          </div>
        </div>

        {!rows.length && (
          <div className="s-prompt-lib-list">
            {primaryModels.map((m) => {
              const checked = selectedPaths.includes(m.path);
              return (
                <label key={m.path} className="s-prompt-lib-item" style={{ cursor: 'pointer' }}>
                  <div className="s-storage-row-info">
                    <input type="checkbox" checked={checked} disabled={running} onChange={() => toggleSelect(m.path)} />
                    <div className="s-setting-row-text">
                      <strong>{m.name}</strong>
                      <small>{m.quantization || '未知量化'} · {(m.size / 1073741824).toFixed(1)} GB</small>
                    </div>
                  </div>
                </label>
              );
            })}
            {!primaryModels.length && <p className="s-directory-empty">暂无可压测的主模型。</p>}
          </div>
        )}

        {progressText && (
          <div className="s-storage-notice" role="status">
            <UiIcon name={running ? 'activity' : 'check'} size={14} />
            <span>{progressText}</span>
          </div>
        )}

        {rows.length > 0 && (
          <>
            <div className="s-md-table-wrap">
              <table className="s-md-table">
                <thead>
                  <tr>
                    <th>模型</th>
                    <th>量化 / 大小</th>
                    <th>状态</th>
                    <th>TTFT</th>
                    <th>吞吐</th>
                    <th>能力得分</th>
                    <th>显存 / 温度</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.modelPath}>
                      <td title={r.modelName}>{r.modelName}</td>
                      <td>{r.quant} · {r.sizeGB}G</td>
                      <td>
                        <span className={`s-tag ${r.status === 'done' ? 'fit-optimal' : r.status === 'error' ? 'danger' : r.status === 'testing' || r.status === 'starting' ? 'accent' : ''}`}>
                          {r.status === 'pending' ? '等待中' : r.status === 'starting' ? '启动中' : r.status === 'testing' ? '测试中' : r.status === 'done' ? '完成' : (r.error || '失败')}
                        </span>
                      </td>
                      <td>{r.avgTtftMs !== undefined ? `${r.avgTtftMs} ms` : '—'}</td>
                      <td><strong>{r.avgTps !== undefined ? `${r.avgTps} tok/s` : '—'}</strong></td>
                      <td>{r.evalScore !== undefined ? `${r.evalScore}分 (${r.evalPassed})` : '—'}</td>
                      <td>{r.peakVramGB ? `${r.peakVramGB}G` : '—'}{r.gpuTempC !== undefined ? ` · ${r.gpuTempC}°C` : ''}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {!running && (
              <div className="s-modal-footer">
                <button type="button" onClick={() => setRows([])}>重新选模型</button>
                <button type="button" className="primary" onClick={() => void copyMarkdown()}>
                  <UiIcon name="copy" size={13} />
                  复制对比矩阵 (Markdown)
                </button>
              </div>
            )}
          </>
        )}
      </section>
    </div>
  );
}
