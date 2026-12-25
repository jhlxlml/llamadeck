import { useRef, useState } from 'react';
import type { Engine, Model, Preset } from '../types';
import UiIcon from '../UiIcon';
import { appendEvalHistory, EVAL_CASES, type EvalCaseResult } from '../utils/eval-suite';
import { findMatchingDflash } from '../asset-matcher';
import { toastStore } from '../toast-store';

type MatrixRow = {
  id: string;
  modelPath: string;
  modelName: string;
  variantLabel: string;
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

type MatrixHistoryEntry = {
  id: string;
  createdAt: string;
  mode: 'models' | 'ablation';
  ctxSize: number;
  rows: MatrixRow[];
};

const MATRIX_HISTORY_KEY = 'llamadeck_matrix_history_v1';

function loadMatrixHistory(): MatrixHistoryEntry[] {
  try {
    const raw = localStorage.getItem(MATRIX_HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveMatrixHistory(list: MatrixHistoryEntry[]) {
  try {
    localStorage.setItem(MATRIX_HISTORY_KEY, JSON.stringify(list.slice(0, 10)));
  } catch {}
}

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
  const draftModels = models.filter((m) => m.kind === 'draft');
  const [matrixMode, setMatrixMode] = useState<'models' | 'ablation' | 'history'>('models');
  const [selectedPaths, setSelectedPaths] = useState<string[]>([]);
  const [ablationModelPath, setAblationModelPath] = useState<string>(() => basePreset?.modelPath || primaryModels[0]?.path || '');
  const [ctxSize, setCtxSize] = useState(32768);
  const [runSpeed, setRunSpeed] = useState(true);
  const [runEval, setRunEval] = useState(true);
  const [running, setRunning] = useState(false);
  const [rows, setRows] = useState<MatrixRow[]>([]);
  const [history, setHistory] = useState<MatrixHistoryEntry[]>(() => loadMatrixHistory());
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

    type PlanItem = { row: MatrixRow; preset: Preset };
    const defaultBase: Preset = basePreset || {
      id: 'matrix-temp',
      name: 'matrix',
      modelPath: '',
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
    };

    const plan: PlanItem[] = [];
    const activeRunMode: 'models' | 'ablation' = matrixMode === 'ablation' ? 'ablation' : 'models';

    if (activeRunMode === 'ablation') {
      const target = primaryModels.find((m) => m.path === ablationModelPath) || primaryModels[0];
      if (!target) return;
      const shortName = target.name.replace(/\.gguf$/i, '');
      const matchedDflash = findMatchingDflash(target, draftModels, primaryModels);
      const variants: { label: string; apply: (p: Preset) => Preset }[] = [
        {
          label: 'FP16 KV (基线)',
          apply: (p) => ({
            ...p,
            draftModelPath: '',
            speculativeType: 'none',
            officialArgs: { ...p.officialArgs, '--cache-type-k': { enabled: false, value: 'f16' }, '--cache-type-v': { enabled: false, value: 'f16' } },
          }),
        },
        {
          label: 'Q8_0 KV + FA',
          apply: (p) => ({
            ...p,
            draftModelPath: '',
            speculativeType: 'none',
            officialArgs: { ...p.officialArgs, '--flash-attn': { enabled: true, value: 'on' }, '--cache-type-k': { enabled: true, value: 'q8_0' }, '--cache-type-v': { enabled: true, value: 'q8_0' } },
          }),
        },
        {
          label: 'Q4_0 KV + FA',
          apply: (p) => ({
            ...p,
            draftModelPath: '',
            speculativeType: 'none',
            officialArgs: { ...p.officialArgs, '--flash-attn': { enabled: true, value: 'on' }, '--cache-type-k': { enabled: true, value: 'q4_0' }, '--cache-type-v': { enabled: true, value: 'q4_0' } },
          }),
        },
        ...(matchedDflash
          ? [
              {
                label: 'Q8_0 KV + DFlash',
                apply: (p: Preset) => ({
                  ...p,
                  draftModelPath: matchedDflash.path,
                  speculativeType: 'draft-dflash',
                  draftMax: 15,
                  draftGpuLayers: -1,
                  officialArgs: { ...p.officialArgs, '--flash-attn': { enabled: true, value: 'on' }, '--cache-type-k': { enabled: true, value: 'q8_0' }, '--cache-type-v': { enabled: true, value: 'q8_0' } },
                }),
              },
            ]
          : []),
      ];
      variants.forEach((v, idx) => {
        const id = `abl-${idx}-${crypto.randomUUID().slice(0, 6)}`;
        plan.push({
          row: {
            id,
            modelPath: target.path,
            modelName: shortName,
            variantLabel: v.label,
            quant: target.quantization || '—',
            sizeGB: (target.size / 1073741824).toFixed(1),
            status: 'pending',
          },
          preset: v.apply({
            ...defaultBase,
            id,
            name: `${shortName} (${v.label})`,
            launchMode: 'single',
            serviceRole: 'chat',
            modelPath: target.path,
            contextSize: ctxSize,
          }),
        });
      });
    } else {
      const picked = primaryModels.filter((m) => selectedPaths.includes(m.path));
      if (!picked.length) return;
      picked.forEach((m, idx) => {
        const shortName = m.name.replace(/\.gguf$/i, '');
        const id = `mod-${idx}-${crypto.randomUUID().slice(0, 6)}`;
        plan.push({
          row: {
            id,
            modelPath: m.path,
            modelName: shortName,
            variantLabel: `ctx ${Math.round(ctxSize / 1024)}K`,
            quant: m.quantization || '—',
            sizeGB: (m.size / 1073741824).toFixed(1),
            status: 'pending',
          },
          preset: {
            ...defaultBase,
            id,
            name: shortName,
            launchMode: 'single',
            serviceRole: 'chat',
            modelPath: m.path,
            contextSize: ctxSize,
          },
        });
      });
    }

    cancelRef.current = false;
    setRunning(true);
    let workingRows = plan.map((p) => p.row);
    setRows(workingRows);

    const updateRow = (id: string, patch: Partial<MatrixRow>) => {
      workingRows = workingRows.map((r) => (r.id === id ? { ...r, ...patch } : r));
      setRows(workingRows);
    };

    try {
      await window.llama.stopServer().catch(() => {});
      for (let i = 0; i < plan.length; i += 1) {
        if (cancelRef.current) break;
        const { row, preset: matrixPreset } = plan[i];
        const label = activeRunMode === 'ablation' ? `${row.modelName} [${row.variantLabel}]` : row.modelName;
        setProgressText(`(${i + 1}/${plan.length}) 正在启动 ${label}…`);
        updateRow(row.id, { status: 'starting' });

        const readyPromise = waitServerReady(120000);
        try {
          await window.llama.startServer({ preset: matrixPreset, engine: activeEngine });
        } catch (err) {
          updateRow(row.id, { status: 'error', error: String(err) });
          continue;
        }
        const ok = await readyPromise;
        if (!ok || cancelRef.current) {
          updateRow(row.id, { status: 'error', error: cancelRef.current ? '已中止' : '服务启动失败或超时' });
          await window.llama.stopServer().catch(() => {});
          continue;
        }

        updateRow(row.id, { status: 'testing' });
        let avgTtftMs = 0;
        let avgTps = 0;
        const speedRuns: { ttftMs: number; tps: number; elapsedMs: number }[] = [];

        if (runSpeed) {
          for (let r = 0; r < SPEED_PROMPTS.length; r += 1) {
            if (cancelRef.current) break;
            setProgressText(`(${i + 1}/${plan.length}) ${label} · 吞吐测速 ${r + 1}/${SPEED_PROMPTS.length}…`);
            const res = await runSingleChat(row.modelName, SPEED_PROMPTS[r], 512);
            if (res) speedRuns.push(res);
          }
          if (speedRuns.length) {
            avgTtftMs = Math.round(speedRuns.reduce((s, x) => s + x.ttftMs, 0) / speedRuns.length);
            avgTps = Number((speedRuns.reduce((s, x) => s + x.tps, 0) / speedRuns.length).toFixed(1));
            await window.llama.saveBenchmark?.({
              id: crypto.randomUUID(),
              createdAt: new Date().toISOString(),
              model: label,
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
            setProgressText(`(${i + 1}/${plan.length}) ${label} · 能力评测 ${e + 1}/${EVAL_CASES.length} (${c.title})…`);
            const res = await runSingleChat(row.modelName, c.prompt, 4096);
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
              model: label,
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

        updateRow(row.id, { status: 'done', avgTtftMs, avgTps, evalScore, evalPassed, peakVramGB, gpuTempC });
        await window.llama.stopServer().catch(() => {});
      }

      if (workingRows.some((r) => r.status === 'done')) {
        const entry: MatrixHistoryEntry = {
          id: crypto.randomUUID(),
          createdAt: new Date().toISOString(),
          mode: activeRunMode,
          ctxSize,
          rows: workingRows,
        };
        const nextHistory = [entry, ...history].slice(0, 10);
        setHistory(nextHistory);
        saveMatrixHistory(nextHistory);
      }
      setProgressText(cancelRef.current ? '矩阵压测已中止' : '全部矩阵压测已完成并已自动归档！');
    } finally {
      setRunning(false);
    }
  };

  const abortMatrix = async () => {
    cancelRef.current = true;
    await window.llama.chatAbort?.().catch(() => {});
    await window.llama.stopServer().catch(() => {});
  };

  const copyMarkdown = async (targetRows = rows) => {
    const md = [
      `### LlamaDeck 矩阵压测对比（ctx=${ctxSize}）`,
      '',
      '| 模型 | 配置方案 | 量化 / 大小 | 平均 TTFT | 吞吐速度 | 能力评测 | 显存占用 | GPU 温度 |',
      '| --- | --- | --- | --- | --- | --- | --- | --- |',
      ...targetRows.map(
        (r) =>
          `| ${r.modelName} | ${r.variantLabel} | ${r.quant} (${r.sizeGB} GB) | ${r.avgTtftMs ?? '—'} ms | ${r.avgTps ?? '—'} tok/s | ${r.evalScore !== undefined ? `${r.evalScore}分 (${r.evalPassed})` : '—'} | ${r.peakVramGB ? `${r.peakVramGB} GB` : '—'} | ${r.gpuTempC !== undefined ? `${r.gpuTempC}°C` : '—'} |`,
      ),
    ].join('\n');
    try {
      await navigator.clipboard.writeText(md);
      toastStore.push('已复制矩阵压测对比表（Markdown）。', 'success');
    } catch {}
  };

  const exportCsv = (targetRows = rows) => {
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const csv = [
      ['模型', '配置方案', '量化', '大小(GB)', '平均TTFT(ms)', '吞吐(tok/s)', '能力得分', '通过率', '显存(GB)', '温度(C)'],
      ...targetRows.map((r) => [
        r.modelName,
        r.variantLabel,
        r.quant,
        r.sizeGB,
        r.avgTtftMs ?? '',
        r.avgTps ?? '',
        r.evalScore ?? '',
        r.evalPassed ?? '',
        r.peakVramGB ?? '',
        r.gpuTempC ?? '',
      ]),
    ]
      .map((line) => line.map(esc).join(','))
      .join('\r\n');
    const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `llamadeck-matrix-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    toastStore.push('已导出矩阵压测 CSV 文件。', 'success');
  };

  return (
    <div className="s-model-modal" role="dialog" aria-modal="true" aria-label="多模型全自动矩阵压测" onClick={running ? undefined : onClose}>
      <section className="s-downloader" onClick={(e) => e.stopPropagation()}>
        <header>
          <div>
            <h2>全自动矩阵压测与参数消融</h2>
            <p>支持多模型横向对比，或同一模型自动对比 FP16 / Q8_0 / Q4_0 KV 与 DFlash 投机加速收益</p>
          </div>
          <button type="button" className="s-close" aria-label="关闭" disabled={running} onClick={onClose}>
            <UiIcon name="close" size={18} />
          </button>
        </header>

        <div className="s-connect-tabs" role="tablist">
          <button type="button" role="tab" aria-selected={matrixMode === 'models'} className={`s-kind-pill ${matrixMode === 'models' ? 'active' : ''}`} disabled={running} onClick={() => { setMatrixMode('models'); setRows([]); }}>
            多模型横向对比
          </button>
          <button type="button" role="tab" aria-selected={matrixMode === 'ablation'} className={`s-kind-pill ${matrixMode === 'ablation' ? 'active' : ''}`} disabled={running} onClick={() => { setMatrixMode('ablation'); setRows([]); }}>
            同模型参数消融
          </button>
          <button type="button" role="tab" aria-selected={matrixMode === 'history'} className={`s-kind-pill ${matrixMode === 'history' ? 'active' : ''}`} disabled={running} onClick={() => setMatrixMode('history')}>
            历史矩阵 ({history.length})
          </button>
        </div>

        {matrixMode !== 'history' && (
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
                  disabled={(matrixMode === 'models' ? selectedPaths.length < 1 : !ablationModelPath) || (!runSpeed && !runEval)}
                  onClick={() => void startMatrix()}
                >
                  <UiIcon name="play" size={13} />
                  {matrixMode === 'ablation' ? '开始参数消融对比' : `开始矩阵压测 (${selectedPaths.length})`}
                </button>
              )}
            </div>
          </div>
        )}

        {matrixMode === 'models' && !rows.length && (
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

        {matrixMode === 'ablation' && !rows.length && (
          <div className="s-prompt-lib-form">
            <label className="s-field">
              <span className="s-field-label"><span>选择目标主模型</span></span>
              <select value={ablationModelPath} disabled={running} onChange={(e) => setAblationModelPath(e.target.value)}>
                {primaryModels.map((m) => (
                  <option key={m.path} value={m.path}>{m.name} ({m.quantization || 'GGUF'} · {(m.size / 1073741824).toFixed(1)} GB)</option>
                ))}
              </select>
            </label>
            <p className="s-settings-desc">
              将自动串行对比：<strong>FP16 KV (基线)</strong> → <strong>Q8_0 KV + Flash Attention</strong> → <strong>Q4_0 KV + Flash Attention</strong>
              {(() => {
                const sel = primaryModels.find((m) => m.path === ablationModelPath);
                return sel && findMatchingDflash(sel, draftModels, primaryModels) ? ' → Q8_0 KV + 同目录 DFlash 投机加速' : '';
              })()}。
            </p>
          </div>
        )}

        {matrixMode === 'history' && (
          <div className="s-prompt-lib-list">
            {history.length === 0 ? (
              <p className="s-directory-empty">暂无历史矩阵压测记录。</p>
            ) : (
              history.map((entry) => (
                <div key={entry.id} className="s-prompt-lib-item">
                  <div className="s-setting-row-text">
                    <strong>
                      {entry.mode === 'ablation' ? '同模型参数消融' : '多模型横向对比'} · ctx {Math.round(entry.ctxSize / 1024)}K · {entry.rows.length} 组
                    </strong>
                    <small>{new Date(entry.createdAt).toLocaleString()} · {entry.rows.map((r) => r.modelName).slice(0, 3).join(', ')}</small>
                  </div>
                  <div className="s-settings-buttons">
                    <button type="button" onClick={() => { setRows(entry.rows); setCtxSize(entry.ctxSize); setMatrixMode(entry.mode); }}>查看</button>
                    <button type="button" onClick={() => exportCsv(entry.rows)}>CSV</button>
                    <button
                      type="button"
                      className="s-icon-btn-sm"
                      title="删除记录"
                      aria-label="删除历史矩阵"
                      onClick={() => {
                        const next = history.filter((h) => h.id !== entry.id);
                        setHistory(next);
                        saveMatrixHistory(next);
                      }}
                    >
                      <UiIcon name="trash" size={12} />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {progressText && matrixMode !== 'history' && (
          <div className="s-storage-notice" role="status">
            <UiIcon name={running ? 'activity' : 'check'} size={14} />
            <span>{progressText}</span>
          </div>
        )}

        {rows.length > 0 && matrixMode !== 'history' && (
          <>
            <div className="s-md-table-wrap">
              <table className="s-md-table">
                <thead>
                  <tr>
                    <th>模型</th>
                    <th>方案</th>
                    <th>状态</th>
                    <th>TTFT</th>
                    <th>吞吐</th>
                    <th>能力得分</th>
                    <th>显存 / 温度</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.id}>
                      <td title={r.modelName}>{r.modelName}</td>
                      <td>{r.variantLabel}</td>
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
                <button type="button" onClick={() => setRows([])}>重新配置</button>
                <button type="button" onClick={() => exportCsv(rows)}>
                  <UiIcon name="download" size={13} />
                  导出 CSV
                </button>
                <button type="button" className="primary" onClick={() => void copyMarkdown(rows)}>
                  <UiIcon name="copy" size={13} />
                  复制 Markdown
                </button>
              </div>
            )}
          </>
        )}
      </section>
    </div>
  );
}
