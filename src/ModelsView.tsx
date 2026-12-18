import { useEffect, useMemo, useRef, useState } from 'react';
import type { Model } from './types';
import UiIcon from './UiIcon';

type CheckResult = { valid: boolean; message: string; size?: number; modifiedAt?: number };
const formatSize = (size: number) => size >= 1073741824 ? `${(size / 1073741824).toFixed(2)} GB` : `${(size / 1048576).toFixed(1)} MB`;
type Props = { models: Model[]; query: string; directories: string[]; loading?: boolean; onQuery: (value: string) => void; onAddDirectory: () => void; onScan: () => void; onRemoveDirectory: (directory: string) => void; onUse: (model: Model) => void; onToggleFavorite: (model: Model) => void; onCheck: (model: Model) => Promise<CheckResult> };

export default function ModelsView({ models, query, directories, loading = false, onQuery, onAddDirectory, onScan, onRemoveDirectory, onUse, onToggleFavorite, onCheck }: Props) {
  const [visibleCount, setVisibleCount] = useState(80);
  const [kindFilter, setKindFilter] = useState<'all' | Model['kind']>('all');
  const [quantFilter, setQuantFilter] = useState('all');
  const [detail, setDetail] = useState<{ model: Model; check?: CheckResult; loading: boolean } | null>(null);
  const request = useRef(0);
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeDetail = () => { request.current++; setDetail(null); };
  const kindLabel = (kind: Model['kind']) => kind === 'mmproj' ? '视觉投影' : kind === 'draft' ? 'Draft 模型' : kind === 'lora' ? 'LoRA' : '主模型';
  const quantizations = useMemo(() => [...new Set(models.map((model) => model.quantization).filter(Boolean) as string[])].sort(), [models]);
  const filtered = useMemo(() => models.filter((model) => kindFilter === 'all' || model.kind === kindFilter).filter((model) => quantFilter === 'all' || model.quantization === quantFilter).filter((model) => `${model.name} ${model.architecture || ''} ${model.quantization || ''}`.toLowerCase().includes(query.toLowerCase())).sort((a, b) => Number(b.favorite) - Number(a.favorite) || (b.lastUsed || 0) - (a.lastUsed || 0) || a.name.localeCompare(b.name)), [models, query, kindFilter, quantFilter]);
  useEffect(() => setVisibleCount(80), [query, models, kindFilter, quantFilter]);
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
  const openDetail = async (model: Model) => { const id = ++request.current; setDetail({ model, loading: true }); try { const check = await onCheck(model); if (request.current === id) setDetail({ model, check, loading: false }); } catch (error) { if (request.current === id) setDetail({ model, check: { valid: false, message: String(error) }, loading: false }); } };
  return <>
    <div className="s-toolbar"><input value={query} onChange={(event) => onQuery(event.target.value)} placeholder="搜索模型" aria-label="搜索模型" /><select value={kindFilter} onChange={(event) => setKindFilter(event.target.value as typeof kindFilter)} aria-label="模型类型筛选"><option value="all">全部类型</option><option value="model">主模型</option><option value="draft">Draft</option><option value="mmproj">视觉投影</option><option value="lora">LoRA</option></select><select value={quantFilter} onChange={(event) => setQuantFilter(event.target.value)} aria-label="量化类型筛选"><option value="all">全部量化</option>{quantizations.map((quant) => <option key={quant} value={quant}>{quant}</option>)}</select><button className="s-toolbar-action" title="添加模型目录" aria-label="添加模型目录" onClick={onAddDirectory}><UiIcon name="folder-plus" /><span>添加目录</span></button><button className="s-toolbar-action" title="重新扫描模型" aria-label="重新扫描模型" onClick={onScan}><UiIcon name="refresh" /><span>重新扫描</span></button></div>
    <div className="s-paths">{directories.map((directory) => <span className="s-path-item" key={directory}><span className="s-path-text" title={directory}>{directory}</span><button className="s-path-remove" title="移除模型目录" aria-label={`移除模型目录 ${directory}`} onClick={() => onRemoveDirectory(directory)}><UiIcon name="close" size={14} /></button></span>)}</div>
    {loading ? <div className="s-model-skeletons" aria-label="正在扫描模型"><i /><i /><i /></div> : filtered.length ? <div className="s-models">{filtered.slice(0, visibleCount).map((model) => <article key={model.path}><div className="s-model-main"><h3>{model.favorite && <span className="s-model-star"><UiIcon name="star-filled" size={14} /></span>}{model.name}</h3><div className="s-model-tags"><span className="s-tag accent">{kindLabel(model.kind)}</span>{model.architecture && <span className="s-tag">{model.architecture}</span>}{model.quantization && <span className="s-tag">{model.quantization}</span>}<span className="s-tag">{formatSize(model.size)}</span>{model.shardCount && <span className={`s-tag ${model.missingShards?.length ? 'danger' : ''}`}>{model.missingShards?.length ? `分片缺失 (${model.foundShards}/${model.shardCount})` : `${model.shardCount} 分片`}</span>}</div><small>{model.parameterCount ? `${model.parameterCount}B 参数` : '未知参数量'}{model.contextLength ? ` · 上下文 ${model.contextLength.toLocaleString()}` : ''}{model.estimatedMemoryMB ? ` · 预计内存 ${(model.estimatedMemoryMB / 1024).toFixed(1)} GB` : ''}</small></div><div className="s-model-actions" role="group" aria-label={`${model.name} 操作`}>
        <button type="button" className={`s-model-action s-model-favorite ${model.favorite ? 'is-favorite' : ''}`} title={model.favorite ? '取消收藏' : '收藏模型'} aria-label={`${model.favorite ? '取消收藏' : '收藏模型'} ${model.name}`} aria-pressed={Boolean(model.favorite)} onClick={() => onToggleFavorite(model)}><UiIcon name={model.favorite ? 'star-filled' : 'star'} size={16} /></button>
        <button type="button" className="s-model-action s-model-detail" onClick={() => void openDetail(model)}><UiIcon name="info" size={15} /><span>详情</span></button>
        <button type="button" className="s-model-action s-model-use" onClick={() => onUse(model)}><UiIcon name="play" size={13} /><span>{model.kind === 'mmproj' ? '设为视觉投影' : model.kind === 'draft' ? '设为 Draft' : model.kind === 'lora' ? '设为 LoRA' : '设为主模型'}</span></button>
      </div></article>)}</div> : <div className="s-empty"><strong>{query || kindFilter !== 'all' || quantFilter !== 'all' ? '没有匹配的模型' : '模型库为空'}</strong><span>{query || kindFilter !== 'all' || quantFilter !== 'all' ? '尝试调整搜索词或筛选条件。' : '添加一个模型目录后重新扫描即可开始使用。'}</span>{!directories.length && <button className="primary" onClick={onAddDirectory}><UiIcon name="folder-plus" size={15} />添加模型目录</button>}</div>}
    {visibleCount < filtered.length && <button className="s-load-more" onClick={() => setVisibleCount((count) => count + 80)}>显示更多（{filtered.length - visibleCount}）</button>}
    {detail && <div ref={dialogRef} className="s-model-modal" role="dialog" aria-modal="true" aria-label="模型详情"><section><header><div><h2>{detail.model.name}</h2><p>{kindLabel(detail.model.kind)}</p></div><button className="s-close" aria-label="关闭详情" onClick={closeDetail}><UiIcon name="close" size={18} /></button></header>{detail.loading ? <p>正在校验模型文件…</p> : <dl><dt>架构</dt><dd>{detail.model.architecture || '未识别'}</dd><dt>量化类型</dt><dd>{detail.model.quantization || '未识别'}</dd><dt>参数量</dt><dd>{detail.model.parameterCount ? `${detail.model.parameterCount}B` : '未识别'}</dd><dt>上下文长度</dt><dd>{detail.model.contextLength?.toLocaleString() || '未识别'}</dd><dt>基础内存粗估</dt><dd>{detail.model.estimatedMemoryMB ? `${(detail.model.estimatedMemoryMB / 1024).toFixed(1)} GB（估算）` : '未估算'}</dd><dt>文件大小</dt><dd>{formatSize(detail.check?.size || detail.model.size)}{detail.model.shardCount ? `（共 ${detail.model.shardCount} 分片，已找到 ${detail.model.foundShards ?? detail.model.shardCount} 个${detail.model.missingShards?.length ? `，缺失 #${detail.model.missingShards.join(', #')}` : ''}）` : ''}</dd><dt>修改时间</dt><dd>{detail.check?.modifiedAt ? new Date(detail.check.modifiedAt).toLocaleString() : '未读取'}</dd><dt>结构检查</dt><dd className={detail.check?.valid ? 'ok' : 'bad'}>{detail.check?.message || '未校验'}</dd><dt>路径</dt><dd className="path"><span title={detail.model.path}>{detail.model.path}</span><button type="button" onClick={() => void navigator.clipboard.writeText(detail.model.path)} aria-label="复制模型路径">复制</button><button type="button" onClick={() => void window.llama?.revealModel?.(detail.model.path)} aria-label="在资源管理器中显示">打开目录</button></dd></dl>}</section></div>}
  </>;
}
