import { useEffect, useMemo, useRef, useState } from 'react';
import type { Engine, HardwareSnapshot, Model, ModelCheckResult, ModelMeta, Preset } from './types';
import UiIcon, { type UiIconName } from './UiIcon';
import { useI18n } from './i18n-context';
import ModelDownloaderModal from './ModelDownloaderModal';
import ModelToolsModal from './ModelToolsModal';
import MatrixBenchmarkModal from './components/MatrixBenchmarkModal';
import { confirmDialog } from './confirm-dialog';
import { toastStore } from './toast-store';
import { groupModelsByFamily } from './asset-matcher';
import { evaluateModelQuickFit } from './auto-tune';
import { loadEvalHistory } from './utils/eval-suite';
import type { BenchmarkRecord } from './types';

type CheckResult = ModelCheckResult;
const formatSize = (size: number) => size >= 1073741824 ? `${(size / 1073741824).toFixed(2)} GB` : `${(size / 1048576).toFixed(1)} MB`;
type Props = { models: Model[]; engines?: Engine[]; activeEngineId?: string; basePreset?: Preset; hardware?: HardwareSnapshot | null; query: string; directories: string[]; defaultDownloadDir?: string; loading?: boolean; modelMeta?: Record<string, ModelMeta>; onQuery: (value: string) => void; onAddDirectory: () => void; onScan: () => void; onRemoveDirectory: (directory: string) => void; onUse: (model: Model) => void; onUseAndStart?: (model: Model) => void; onToggleFavorite: (model: Model) => void; onUpdateMeta?: (path: string, meta: ModelMeta) => void; onCheck: (model: Model) => Promise<CheckResult> };

export default function ModelsView({ models, engines = [], activeEngineId, basePreset, hardware = null, query, directories, defaultDownloadDir, loading = false, modelMeta = {}, onQuery, onAddDirectory, onScan, onRemoveDirectory, onUse, onUseAndStart, onToggleFavorite, onUpdateMeta, onCheck }: Props) {
  const { t } = useI18n();
  const [visibleCount, setVisibleCount] = useState(80);
  const [kindFilter, setKindFilter] = useState<'all' | Model['kind']>('all');
  const [quantFilter, setQuantFilter] = useState('all');
  const [tagFilter, setTagFilter] = useState('all');
  const [dirFilter, setDirFilter] = useState('all');
  const [fitOnly, setFitOnly] = useState(false);
  const [favOnly, setFavOnly] = useState(false);
  const [auditOpen, setAuditOpen] = useState(false);
  const [sortBy, setSortBy] = useState<'default' | 'size-desc' | 'size-asc' | 'name'>('default');
  const [viewMode, setViewMode] = useState<'flat' | 'grouped'>(() => {
    try { return localStorage.getItem('llamadeck_models_view_v1') === 'grouped' ? 'grouped' : 'flat'; } catch { return 'flat'; }
  });
  const setAndSaveViewMode = (mode: 'flat' | 'grouped') => {
    setViewMode(mode);
    try { localStorage.setItem('llamadeck_models_view_v1', mode); } catch {}
  };
  const [detail, setDetail] = useState<{ model: Model; check?: CheckResult; loading: boolean } | null>(null);
  const [downloaderOpen, setDownloaderOpen] = useState(false);
  const [toolsOpen, setToolsOpen] = useState(false);
  const [matrixOpen, setMatrixOpen] = useState(false);
  const [benchList, setBenchList] = useState<BenchmarkRecord[]>([]);
  const evalList = useMemo(() => loadEvalHistory(), []);

  useEffect(() => {
    window.llama?.listBenchmarks?.().then(setBenchList).catch(() => {});
  }, []);

  const modelPerfMap = useMemo(() => {
    const norm = (s: string) => (s.split(/[\\/]/).pop() || s).replace(/\.gguf$/i, '').toLowerCase();
    const map = new Map<string, { tps?: number; score?: number }>();
    for (const b of benchList) {
      const k = norm(b.model);
      if (!map.has(k)) map.set(k, { tps: b.avgTps });
    }
    for (const e of evalList) {
      const k = norm(e.model);
      const cur = map.get(k) || {};
      if (cur.score === undefined) map.set(k, { ...cur, score: e.score });
    }
    return map;
  }, [benchList, evalList]);
  const [draftTags, setDraftTags] = useState('');
  const [draftNote, setDraftNote] = useState('');
  const request = useRef(0);
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeDetail = () => { request.current++; setDetail(null); };
  const kindLabel = (kind: Model['kind']) => kind === 'mmproj' ? '视觉投影' : kind === 'draft' ? 'Draft 模型' : kind === 'lora' ? 'LoRA' : '主模型';
  const kindKey = (kind: Model['kind']) => kind || 'model';
  const kindIcon = (kind: Model['kind']): UiIconName => kind === 'mmproj' ? 'eye' : kind === 'draft' ? 'zap' : kind === 'lora' ? 'sparkles' : 'cube';
  const quantTone = (quant?: string) => {
    const q = (quant || '').toUpperCase();
    if (/^(F32|F16|BF16)$/.test(q)) return 'quant-fp';
    if (q.startsWith('Q8')) return 'quant-q8';
    if (q.startsWith('IQ') || q.startsWith('Q2') || q.startsWith('Q3')) return 'quant-low';
    return '';
  };
  const kindCounts = useMemo(() => {
    const counts = { all: models.length, model: 0, draft: 0, mmproj: 0, lora: 0 };
    for (const m of models) {
      const k = kindKey(m.kind);
      counts[k] += 1;
    }
    return counts;
  }, [models]);
  const quantizations = useMemo(() => [...new Set(models.map((model) => model.quantization).filter(Boolean) as string[])].sort(), [models]);
  const allTags = useMemo(() => [...new Set(Object.values(modelMeta).flatMap((item) => item?.tags || []))].sort(), [modelMeta]);
  const totalSizeBytes = useMemo(() => models.reduce((sum, item) => sum + (item.size || 0), 0), [models]);
  const healthAudit = useMemo(() => {
    const missingShards = models.filter((m) => (m.missingShards?.length || 0) > 0);
    const byName = new Map<string, Model[]>();
    for (const m of models) {
      const key = m.name.toLowerCase();
      byName.set(key, [...(byName.get(key) || []), m]);
    }
    const duplicates = [...byName.values()].filter((list) => list.length > 1);
    const primaryDirs = new Set(
      models
        .filter((m) => !m.kind || m.kind === 'model')
        .map((m) => m.path.replace(/[\\/][^\\/]+$/, '').toLowerCase()),
    );
    const orphanMmproj = models.filter(
      (m) => m.kind === 'mmproj' && !primaryDirs.has(m.path.replace(/[\\/][^\\/]+$/, '').toLowerCase()),
    );
    return {
      missingShards,
      duplicates,
      orphanMmproj,
      issueCount: missingShards.length + duplicates.length + orphanMmproj.length,
    };
  }, [models]);
  const filtered = useMemo(() => models.filter((model) => !favOnly || model.favorite).filter((model) => kindFilter === 'all' || model.kind === kindFilter).filter((model) => quantFilter === 'all' || model.quantization === quantFilter).filter((model) => tagFilter === 'all' || (modelMeta[model.path]?.tags || []).includes(tagFilter)).filter((model) => dirFilter === 'all' || model.path.toLowerCase().startsWith(dirFilter.toLowerCase())).filter((model) => !fitOnly || !hardware || evaluateModelQuickFit(model, hardware)?.level !== 'oom').filter((model) => `${model.name} ${model.architecture || ''} ${model.quantization || ''} ${(modelMeta[model.path]?.tags || []).join(' ')} ${modelMeta[model.path]?.note || ''}`.toLowerCase().includes(query.toLowerCase())).sort((a, b) => {
    if (sortBy === 'size-desc') return (b.size || 0) - (a.size || 0);
    if (sortBy === 'size-asc') return (a.size || 0) - (b.size || 0);
    if (sortBy === 'name') return a.name.localeCompare(b.name);
    return Number(b.favorite) - Number(a.favorite) || (b.lastUsed || 0) - (a.lastUsed || 0) || a.name.localeCompare(b.name);
  }), [models, query, favOnly, kindFilter, quantFilter, tagFilter, dirFilter, fitOnly, hardware, sortBy, modelMeta]);
  const filteredSizeBytes = useMemo(() => filtered.reduce((sum, item) => sum + (item.size || 0), 0), [filtered]);
  const familyGroups = useMemo(() => (viewMode === 'grouped' ? groupModelsByFamily(filtered) : []), [filtered, viewMode]);
  const renderModelCard = (model: Model) => {
    const k = kindKey(model.kind);
    const fitBadge = evaluateModelQuickFit(model, hardware);
    const perf = modelPerfMap.get(model.name.replace(/\.gguf$/i, '').toLowerCase());
    return (
      <article key={model.path} className={`s-model-card kind-${k}`}>
        <div className={`s-model-avatar kind-${k}`} aria-hidden="true">
          <UiIcon name={kindIcon(model.kind)} size={18} />
        </div>
        <div className="s-model-main"><h3>{model.favorite && <span className="s-model-star"><UiIcon name="star-filled" size={14} /></span>}{model.name}</h3><div className="s-model-tags"><span className={`s-tag kind-${k}`}>{kindLabel(model.kind)}</span>{fitBadge && <span className={`s-tag fit-${fitBadge.level}`}>{fitBadge.label}</span>}{perf?.tps !== undefined && <span className="s-tag accent" title="历史测速平均吞吐">{perf.tps} tok/s</span>}{perf?.score !== undefined && <span className={`s-tag ${perf.score >= 75 ? 'fit-optimal' : 'fit-offload'}`} title="最近一次能力评测得分">评测 {perf.score}分</span>}{model.architecture && <span className="s-tag">{model.architecture}</span>}{model.quantization && <span className={`s-tag ${quantTone(model.quantization)}`}>{model.quantization}</span>}<span className="s-tag">{formatSize(model.size)}</span>{model.shardCount && <span className={`s-tag ${model.missingShards?.length ? 'danger' : ''}`}>{model.missingShards?.length ? `分片缺失 (${model.foundShards}/${model.shardCount})` : `${model.shardCount} 分片`}</span>}{(modelMeta[model.path]?.tags || []).map((tag) => <span key={tag} className="s-tag">#{tag}</span>)}</div><small>{model.parameterCount ? `${model.parameterCount}B 参数` : '未知参数量'}{model.contextLength ? ` · 上下文 ${model.contextLength.toLocaleString()}` : ''}{model.estimatedMemoryMB ? ` · 预计内存 ${(model.estimatedMemoryMB / 1024).toFixed(1)} GB` : ''}{modelMeta[model.path]?.note ? ` · ${modelMeta[model.path]?.note}` : ''}</small></div><div className="s-model-actions" role="group" aria-label={`${model.name} 操作`}>
          <button type="button" className={`s-model-action s-model-favorite ${model.favorite ? 'is-favorite' : ''}`} title={model.favorite ? '取消收藏' : '收藏模型'} aria-label={`${model.favorite ? '取消收藏' : '收藏模型'} ${model.name}`} aria-pressed={Boolean(model.favorite)} onClick={() => onToggleFavorite(model)}><UiIcon name={model.favorite ? 'star-filled' : 'star'} size={16} /></button>
          <button type="button" className="s-model-action s-model-detail" onClick={() => void openDetail(model)}><UiIcon name="info" size={15} /><span>{t.models.detail}</span></button>
          <button type="button" className="s-model-action s-model-use" onClick={() => onUse(model)}><UiIcon name="play" size={13} /><span>{model.kind === 'mmproj' ? t.models.useMmproj : model.kind === 'draft' ? t.models.useDraft : model.kind === 'lora' ? t.models.useLora : t.models.useModel}</span></button>
          {onUseAndStart && (!model.kind || model.kind === 'model') && (
            <button type="button" className="s-model-action s-model-quicklaunch" title="设为主模型并立即启动服务" aria-label={`立即启动 ${model.name}`} onClick={() => onUseAndStart(model)}>
              <UiIcon name="rocket" size={14} />
            </button>
          )}
        </div>
      </article>
    );
  };
  useEffect(() => setVisibleCount(80), [query, models, kindFilter, quantFilter, tagFilter]);
  useEffect(() => {
    if (!detail) return;
    const previous = document.activeElement as HTMLElement | null;
    dialogRef.current?.querySelector<HTMLButtonElement>('button')?.focus();
    const keydown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); closeDetail(); }
      if (event.key === 'Tab') {
        const elements = Array.from(dialogRef.current?.querySelectorAll<HTMLElement>('button:not([disabled]), [tabindex="0"]') || []);
        const first = elements[0], last = elements[elements.length - 1];
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
        if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
      }
    };
    window.addEventListener('keydown', keydown);
    return () => { window.removeEventListener('keydown', keydown); previous?.focus(); };
  }, [Boolean(detail)]);
  useEffect(() => () => { request.current++; }, []);
  const openDetail = async (model: Model) => {
    const id = ++request.current;
    const existing = modelMeta[model.path] || {};
    setDraftTags((existing.tags || []).join(', '));
    setDraftNote(existing.note || '');
    setDetail({ model, loading: true });
    try { const check = await onCheck(model); if (request.current === id) setDetail({ model, check, loading: false }); }
    catch (error) { if (request.current === id) setDetail({ model, check: { valid: false, message: String(error) }, loading: false }); }
  };
  const saveMeta = () => {
    if (!detail || !onUpdateMeta) return;
    const tags = [...new Set(draftTags.split(/[,，\s]+/).map((item) => item.trim()).filter(Boolean))].slice(0, 8);
    onUpdateMeta(detail.model.path, { tags, note: draftNote.trim().slice(0, 200) });
  };
  const trashCurrentModel = async () => {
    if (!detail || typeof window.llama?.trashModel !== 'function') return;
    const ok = await confirmDialog({
      title: '移入回收站',
      message: `确定将 ${detail.model.name} 移入 Windows 回收站吗？可随时从回收站还原。`,
      confirmLabel: '移入回收站',
      danger: true,
    });
    if (!ok) return;
    try {
      await window.llama.trashModel(detail.model.path);
      closeDetail();
      toastStore.push(`已将 ${detail.model.name} 移入回收站。`, 'success');
      onScan();
    } catch (err) {
      toastStore.push(`删除失败：${String(err)}`, 'error');
    }
  };
  return <>
    <div className="s-toolbar">
      <div className="s-toolbar-search">
        <UiIcon name="search" size={14} />
        <input value={query} onChange={(event) => onQuery(event.target.value)} placeholder={t.models.searchPlaceholder} aria-label={t.models.searchPlaceholder} />
      </div>
      <div className="s-toolbar-filters">
        {directories.length > 1 && (
          <select value={dirFilter} onChange={(event) => setDirFilter(event.target.value)} aria-label="按目录筛选">
            <option value="all">全部目录 ({directories.length})</option>
            {directories.map((dir) => (
              <option key={dir} value={dir}>{dir.split(/[\\/]/).filter(Boolean).pop() || dir}</option>
            ))}
          </select>
        )}
        <select value={quantFilter} onChange={(event) => setQuantFilter(event.target.value)} aria-label={t.models.allQuants}><option value="all">{t.models.allQuants}</option>{quantizations.map((quant) => <option key={quant} value={quant}>{quant}</option>)}</select>
        {allTags.length > 0 && <select value={tagFilter} onChange={(event) => setTagFilter(event.target.value)} aria-label={t.models.allTags}><option value="all">{t.models.allTags}</option>{allTags.map((tag) => <option key={tag} value={tag}>#{tag}</option>)}</select>}
        <select value={sortBy} onChange={(event) => setSortBy(event.target.value as typeof sortBy)} aria-label={t.models.sortLabel}><option value="default">{t.models.sortDefault}</option><option value="size-desc">{t.models.sortSizeDesc}</option><option value="size-asc">{t.models.sortSizeAsc}</option><option value="name">{t.models.sortName}</option></select>
      </div>
      <div className="s-toolbar-actions">
        <button type="button" className="s-toolbar-action s-icon-btn" title="多模型全自动矩阵压测" aria-label="多模型全自动矩阵压测" onClick={() => setMatrixOpen(true)}><UiIcon name="activity" size={16} /></button>
        <button type="button" className="s-toolbar-action s-icon-btn" title={t.models.toolbox} aria-label={t.models.toolbox} onClick={() => setToolsOpen(true)}><UiIcon name="wrench" size={16} /></button>
        <button type="button" className="s-toolbar-action s-icon-btn" title={t.models.onlineDownload} aria-label={t.models.onlineDownload} onClick={() => setDownloaderOpen(true)}><UiIcon name="download" size={16} /></button>
        <button type="button" className="s-toolbar-action s-icon-btn" title={t.models.addDir} aria-label={t.models.addDir} onClick={onAddDirectory}><UiIcon name="folder-plus" size={16} /></button>
        <button type="button" className="s-toolbar-action s-icon-btn" title={t.models.rescan} aria-label={t.models.rescan} onClick={onScan}><UiIcon name="refresh" size={16} /></button>
      </div>
    </div>
    {models.length > 0 && (
      <div className="s-library-bar">
        <div className="s-kind-pills" role="tablist" aria-label={t.models.allKinds}>
          {(
            [
              ['all', t.models.allKinds, kindCounts.all],
              ['model', '主模型', kindCounts.model],
              ['draft', 'Draft / DFlash', kindCounts.draft],
              ['mmproj', '视觉投影', kindCounts.mmproj],
              ['lora', 'LoRA', kindCounts.lora],
            ] as const
          )
            .filter(([key, , count]) => key === 'all' || count > 0 || kindFilter === key)
            .map(([key, label, count]) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={kindFilter === key}
                className={`s-kind-pill kind-${key} ${kindFilter === key ? 'active' : ''}`}
                onClick={() => setKindFilter(key)}
              >
                {key !== 'all' && <i className="s-kind-dot" aria-hidden="true" />}
                <span>{label}</span>
                <em>{count}</em>
              </button>
            ))}
        </div>
        <div className="s-library-right">
          {healthAudit.issueCount > 0 && (
            <button
              type="button"
              className={`s-kind-pill s-audit-pill ${auditOpen ? 'active' : ''}`}
              title="查看缺失分片、同名重复模型或孤立视觉投影"
              onClick={() => setAuditOpen((v) => !v)}
            >
              <UiIcon name="alert" size={12} />
              <span>体检提示</span>
              <em>{healthAudit.issueCount}</em>
            </button>
          )}
          {models.some((m) => m.favorite) && (
            <button
              type="button"
              className={`s-kind-pill ${favOnly ? 'active' : ''}`}
              title="仅显示已收藏的模型"
              onClick={() => setFavOnly((v) => !v)}
            >
              <UiIcon name="star-filled" size={12} />
              <span>仅看收藏</span>
            </button>
          )}
          {hardware && (
            <button
              type="button"
              className={`s-kind-pill ${fitOnly ? 'active' : ''}`}
              title="隐藏超出当前显存与内存承载能力的模型"
              onClick={() => setFitOnly((v) => !v)}
            >
              <UiIcon name="cpu" size={12} />
              <span>仅看适配</span>
            </button>
          )}
          <div className="s-library-summary">
            <span><UiIcon name="hard-drive" size={13} />总计 <strong>{formatSize(totalSizeBytes)}</strong></span>
            {filtered.length !== models.length && <small>当前 {filtered.length} 项 · {formatSize(filteredSizeBytes)}</small>}
          </div>
          <div className="s-mode-switch" role="tablist" aria-label="模型库视图">
            <button type="button" role="tab" aria-selected={viewMode === 'flat'} className={viewMode === 'flat' ? 'active' : ''} onClick={() => setAndSaveViewMode('flat')}>平铺</button>
            <button type="button" role="tab" aria-selected={viewMode === 'grouped'} className={viewMode === 'grouped' ? 'active' : ''} onClick={() => setAndSaveViewMode('grouped')}>按家族</button>
          </div>
        </div>
      </div>
    )}
    {auditOpen && healthAudit.issueCount > 0 && (
      <section className="s-card s-health-banner" role="status">
        <div className="s-section-heading">
          <strong><UiIcon name="alert" size={14} /> 模型库体检报告（发现 {healthAudit.issueCount} 项需关注）</strong>
          <button type="button" className="s-inline-link" onClick={() => setAuditOpen(false)}>收起</button>
        </div>
        <div className="s-health-items">
          {healthAudit.missingShards.map((m) => (
            <button key={`miss-${m.path}`} type="button" className="s-health-item danger" onClick={() => onQuery(m.name)}>
              <span>分片缺失：{m.name}（已找到 {m.foundShards}/{m.shardCount}）</span>
              <small>点击定位</small>
            </button>
          ))}
          {healthAudit.duplicates.map((group) => (
            <button key={`dup-${group[0].name}`} type="button" className="s-health-item warn" onClick={() => onQuery(group[0].name)}>
              <span>同名重复：{group[0].name}（共 {group.length} 份，可清理冗余副本）</span>
              <small>点击筛选</small>
            </button>
          ))}
          {healthAudit.orphanMmproj.map((m) => (
            <button key={`mm-${m.path}`} type="button" className="s-health-item" onClick={() => onQuery(m.name)}>
              <span>未配对视觉投影：{m.name}（同目录未找到主模型）</span>
              <small>点击定位</small>
            </button>
          ))}
        </div>
      </section>
    )}
    <div className="s-paths">{directories.map((directory) => <span className="s-path-item" key={directory}><span className="s-path-text" title={directory}>{directory}</span><button className="s-path-remove" title="移除模型目录" aria-label={`移除模型目录 ${directory}`} onClick={() => onRemoveDirectory(directory)}><UiIcon name="close" size={14} /></button></span>)}</div>
    {loading ? <div className="s-model-skeletons" aria-label="正在扫描模型"><i /><i /><i /></div> : filtered.length ? (viewMode === 'grouped' ? <div className="s-family-list">{familyGroups.map((group) => {
      const kinds = [...new Set(group.models.map((m) => kindKey(m.kind)))];
      return (
        <details key={group.key} className="s-family-group" open>
          <summary>
            <span className="s-family-head">
              <UiIcon name="cube" size={15} />
              <strong>{group.label}</strong>
              <span className="s-family-dots" aria-hidden="true">
                {kinds.map((k) => <i key={k} className={`s-kind-dot kind-${k}`} />)}
              </span>
            </span>
            <span className="s-family-meta">
              <span>{group.models.length} 项</span>
              <span>·</span>
              <strong>{formatSize(group.totalSize)}</strong>
            </span>
          </summary>
          <div className="s-family-body">{group.models.map(renderModelCard)}</div>
        </details>
      );
    })}</div> : <div className="s-models">{filtered.slice(0, visibleCount).map(renderModelCard)}</div>) : <div className="s-empty"><div className="s-chat-offline-icon"><UiIcon name="cube" size={24} /></div><strong>{query || kindFilter !== 'all' || quantFilter !== 'all' ? t.models.noMatchTitle : t.models.emptyTitle}</strong><span>{query || kindFilter !== 'all' || quantFilter !== 'all' ? t.models.noMatchDesc : t.models.emptyDesc}</span><div className="s-settings-buttons">{!directories.length && <button type="button" className="primary" onClick={onAddDirectory}><UiIcon name="folder-plus" size={15} />{t.models.addModelDir}</button>}<button type="button" onClick={() => setDownloaderOpen(true)}><UiIcon name="download" size={15} />{t.models.onlineDownload}</button></div></div>}
    {viewMode === 'flat' && visibleCount < filtered.length && <button className="s-load-more" onClick={() => setVisibleCount((count) => count + 80)}>显示更多（{filtered.length - visibleCount}）</button>}
    {detail && <div ref={dialogRef} className="s-model-modal" role="dialog" aria-modal="true" aria-label="模型详情"><section><header><div><h2>{detail.model.name}</h2><p>{kindLabel(detail.model.kind)}{detail.check?.details?.ggufVersion ? ` · GGUF v${detail.check.details.ggufVersion}` : ''}</p></div><div className="s-settings-buttons"><button type="button" onClick={() => {
      const d = detail.check?.details;
      const lines = [
        `### ${detail.model.name}`,
        `- 架构：${detail.model.architecture || '未知'} | 量化：${detail.model.quantization || '未知'} | 大小：${formatSize(detail.check?.size || detail.model.size)}`,
        `- 参数量：${detail.model.parameterCount ? `${detail.model.parameterCount}B` : '未知'} | 上下文：${detail.model.contextLength?.toLocaleString() || '未知'}`,
        ...(d?.blockCount ? [`- 结构：${d.blockCount} 层 · hidden ${d.embeddingLength || '?'} · heads ${d.headCount || '?'}/${d.headCountKv || '?'}${d.expertCount ? ` · MoE ${d.expertUsedCount || '?'} / ${d.expertCount}` : ''}`] : []),
        ...(d?.chatTemplate ? [`- 内置 chat_template：已包含（${d.chatTemplate.length} 字符）`] : []),
      ].join('\n');
      void navigator.clipboard.writeText(lines);
      toastStore.push('已复制模型规格摘要。', 'success');
    }}><UiIcon name="copy" size={13} />复制规格</button><button className="s-close" aria-label="关闭详情" onClick={closeDetail}><UiIcon name="close" size={18} /></button></div></header>{detail.loading ? <p>正在校验模型文件…</p> : <dl><dt>架构</dt><dd>{detail.model.architecture || '未识别'}{detail.check?.details?.expertCount ? ` · MoE (${detail.check.details.expertUsedCount || '?'}/${detail.check.details.expertCount} 专家)` : ''}</dd><dt>量化类型</dt><dd>{detail.model.quantization || '未识别'}</dd><dt>参数量</dt><dd>{detail.model.parameterCount ? `${detail.model.parameterCount}B` : '未识别'}</dd><dt>上下文长度</dt><dd>{detail.model.contextLength?.toLocaleString() || '未识别'}</dd>{(detail.check?.details?.blockCount || detail.check?.details?.headCount) && <><dt>内部结构</dt><dd>{detail.check.details.blockCount ? `${detail.check.details.blockCount} 层` : ''}{detail.check.details.embeddingLength ? ` · Hidden ${detail.check.details.embeddingLength}` : ''}{detail.check.details.headCount ? ` · Heads ${detail.check.details.headCount}${detail.check.details.headCountKv ? ` (KV ${detail.check.details.headCountKv})` : ''}` : ''}{detail.check.details.ropeFreqBase ? ` · RoPE ${Math.round(detail.check.details.ropeFreqBase).toLocaleString()}` : ''}</dd></>}{detail.check?.details?.tokenizerModel && <><dt>分词器</dt><dd>{detail.check.details.tokenizerModel}{detail.check.details.tensorCount ? ` · ${detail.check.details.tensorCount} tensors` : ''}</dd></>}<dt>基础内存粗估</dt><dd>{detail.model.estimatedMemoryMB ? `${(detail.model.estimatedMemoryMB / 1024).toFixed(1)} GB（估算）` : '未估算'}</dd><dt>文件大小</dt><dd>{formatSize(detail.check?.size || detail.model.size)}{detail.model.shardCount ? `（共 ${detail.model.shardCount} 分片，已找到 ${detail.model.foundShards ?? detail.model.shardCount} 个${detail.model.missingShards?.length ? `，缺失 #${detail.model.missingShards.join(', #')}` : ''}）` : ''}</dd><dt>修改时间</dt><dd>{detail.check?.modifiedAt ? new Date(detail.check.modifiedAt).toLocaleString() : '未读取'}</dd><dt>结构检查</dt><dd className={detail.check?.valid ? 'ok' : 'bad'}>{detail.check?.message || '未校验'}</dd>{detail.check?.details?.chatTemplate && <><dt>对话模板</dt><dd><details className="s-chat-reasoning"><summary>查看 chat_template（{detail.check.details.chatTemplate.length} 字符）</summary><pre>{detail.check.details.chatTemplate}</pre></details></dd></>}<dt>路径</dt><dd className="path"><span title={detail.model.path}>{detail.model.path}</span><button type="button" onClick={() => void navigator.clipboard.writeText(detail.model.path)} aria-label="复制模型路径">复制</button><button type="button" onClick={() => void window.llama?.revealModel?.(detail.model.path)} aria-label="在资源管理器中显示">打开目录</button><button type="button" className="danger" onClick={() => void trashCurrentModel()} aria-label="移入回收站">移入回收站</button></dd>{onUpdateMeta && <><dt>自定义标签</dt><dd><input type="text" value={draftTags} placeholder="逗号分隔，例如：编码, 视觉, 日常" onChange={(event) => setDraftTags(event.target.value)} /></dd><dt>备注</dt><dd className="s-meta-note-row"><input type="text" value={draftNote} placeholder="记录推荐温度、用途等" onChange={(event) => setDraftNote(event.target.value)} /><button type="button" className="primary" onClick={saveMeta}>保存标注</button></dd></>}</dl>}</section></div>}
    <ModelDownloaderModal open={downloaderOpen} directories={directories} defaultDownloadDir={defaultDownloadDir} onClose={() => setDownloaderOpen(false)} onDownloaded={onScan} />
    <ModelToolsModal
      open={toolsOpen}
      engines={engines}
      models={models}
      onClose={() => setToolsOpen(false)}
      onCompleted={onScan}
      onUseOutput={(outputFile) => onUse({ path: outputFile, name: outputFile.split(/[\\/]/).pop() || outputFile, kind: 'model', size: 0, favorite: false })}
    />
    <MatrixBenchmarkModal
      open={matrixOpen}
      models={models}
      activeEngine={engines.find((e) => e.id === activeEngineId) || engines.find((e) => e.valid)}
      basePreset={basePreset}
      onClose={() => {
        setMatrixOpen(false);
        window.llama?.listBenchmarks?.().then(setBenchList).catch(() => {});
      }}
    />
  </>;
}
