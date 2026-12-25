import { useEffect, useRef, useState } from 'react';
import type { ModelDownloadProgress, OnlineModelFile, OnlineModelRepo, OnlineModelSource } from './types';
import UiIcon from './UiIcon';
import { toastStore } from './toast-store';

function parseDirectRepo(raw: string): { repoId: string; detectedSource?: OnlineModelSource } | null {
  const s = raw.trim();
  if (!s) return null;
  const ms = s.match(/modelscope\.cn\/models\/([A-Za-z0-9._-]+\/[A-Za-z0-9._-]+)/i);
  if (ms) return { repoId: ms[1], detectedSource: 'modelscope' };
  const hf = s.match(/(?:huggingface\.co|hf-mirror\.com)\/([A-Za-z0-9._-]+\/[A-Za-z0-9._-]+)/i);
  if (hf) return { repoId: hf[1], detectedSource: s.includes('hf-mirror.com') ? 'hf-mirror' : undefined };
  if (/^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+$/.test(s)) return { repoId: s };
  return null;
}

const isRecommendedQuant = (file: OnlineModelFile) => {
  const q = (file.quant || '').toUpperCase();
  const n = file.filename.toLowerCase();
  if (n.includes('mmproj')) return '视觉投影';
  if (/^(Q4_K_M|Q4_K_XL|UD-Q4_K_XL|Q5_K_M|Q8_0)$/.test(q)) return '推荐';
  return '';
};

const quickQueries = ['Qwen2.5-7B', 'DeepSeek-R1', 'Gemma-3', 'Llama-3.2'];

const fmtSpeed = (bps: number) =>
  bps >= 1048576 ? `${(bps / 1048576).toFixed(1)} MB/s` : bps >= 1024 ? `${Math.round(bps / 1024)} KB/s` : `${bps} B/s`;

const fmtGB = (bytes: number) =>
  bytes >= 1073741824 ? `${(bytes / 1073741824).toFixed(2)} GB` : `${(bytes / 1048576).toFixed(1)} MB`;

export default function ModelDownloaderModal({
  open,
  directories,
  defaultDownloadDir,
  onClose,
  onDownloaded,
}: {
  open: boolean;
  directories: string[];
  defaultDownloadDir?: string;
  onClose: () => void;
  onDownloaded: () => void;
}) {
  const [source, setSource] = useState<OnlineModelSource>('hf-mirror');
  const [searchText, setSearchText] = useState('');
  const [searching, setSearching] = useState(false);
  const [repos, setRepos] = useState<OnlineModelRepo[]>([]);
  const [selectedRepo, setSelectedRepo] = useState('');
  const [files, setFiles] = useState<OnlineModelFile[]>([]);
  const [filesLoading, setFilesLoading] = useState(false);
  const [targetDir, setTargetDir] = useState(() => defaultDownloadDir || directories[0] || '');
  const [error, setError] = useState('');
  const [progress, setProgress] = useState<ModelDownloadProgress | null>(null);
  const [queueInfo, setQueueInfo] = useState<{ index: number; total: number } | null>(null);
  const cancelBatchRef = useRef(false);

  useEffect(() => {
    if (defaultDownloadDir) setTargetDir(defaultDownloadDir);
    else if (!targetDir && directories[0]) setTargetDir(directories[0]);
  }, [defaultDownloadDir, directories, targetDir]);

  useEffect(() => {
    if (!open || typeof window.llama?.onModelDownloadProgress !== 'function') return;
    return window.llama.onModelDownloadProgress((payload) => {
      setProgress(payload);
    });
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const selectRepo = async (repoId: string, sourceOverride?: OnlineModelSource) => {
    if (typeof window.llama?.listRepoFiles !== 'function') return;
    const effectiveSource = sourceOverride || source;
    setSelectedRepo(repoId);
    setFilesLoading(true);
    setError('');
    try {
      const list = await window.llama.listRepoFiles({ repoId, source: effectiveSource });
      setFiles(list);
      if (!list.length) setError('该仓库主分支下未找到 .gguf 文件。');
    } catch (err) {
      setError(String(err));
    } finally {
      setFilesLoading(false);
    }
  };

  const runSearch = async (queryOverride?: string) => {
    if (typeof window.llama?.searchOnlineModels !== 'function') return;
    const q = (queryOverride ?? searchText).trim();
    if (queryOverride !== undefined) setSearchText(queryOverride);
    const direct = parseDirectRepo(q);
    if (direct) {
      const nextSource = direct.detectedSource || source;
      if (direct.detectedSource && direct.detectedSource !== source) setSource(direct.detectedSource);
      setRepos([{ id: direct.repoId, downloads: 0, likes: 0, lastModified: '' }]);
      await selectRepo(direct.repoId, nextSource);
      return;
    }
    setSearching(true);
    setError('');
    setSelectedRepo('');
    setFiles([]);
    try {
      const list = await window.llama.searchOnlineModels({ query: q, source, limit: 15 });
      setRepos(list);
      if (!list.length) setError('未找到匹配的 GGUF 仓库，请尝试更换关键词。');
    } catch (err) {
      setError(String(err));
    } finally {
      setSearching(false);
    }
  };

  const startDownload = async (file: OnlineModelFile) => {
    if (!targetDir) {
      setError('请先在模型库中添加至少一个本地模型目录作为保存位置。');
      return;
    }
    if (typeof window.llama?.downloadModel !== 'function') return;
    const queue = file.shards && file.shards.length > 0 ? file.shards : [file];
    cancelBatchRef.current = false;
    setError('');
    try {
      for (let i = 0; i < queue.length; i++) {
        if (cancelBatchRef.current) break;
        const item = queue[i];
        const id = crypto.randomUUID();
        setQueueInfo(queue.length > 1 ? { index: i + 1, total: queue.length } : null);
        setProgress({
          id,
          repoId: selectedRepo,
          filename: item.filename,
          receivedBytes: 0,
          totalBytes: item.size,
          speedBps: 0,
          percent: 0,
          status: 'downloading',
        });
        await window.llama.downloadModel({
          id,
          repoId: selectedRepo,
          filename: item.filename,
          url: item.url,
          targetDir,
        });
      }
      if (!cancelBatchRef.current) {
        toastStore.push(
          queue.length > 1 ? `全部分片下载完成（共 ${queue.length} 个）：${file.filename}` : `模型下载完成：${file.filename}`,
          'success',
        );
        onDownloaded();
      }
    } catch (err) {
      if (!cancelBatchRef.current) setError(String(err));
    } finally {
      setProgress(null);
      setQueueInfo(null);
    }
  };

  const cancelDownload = async () => {
    if (!progress || typeof window.llama?.cancelModelDownload !== 'function') return;
    cancelBatchRef.current = true;
    await window.llama.cancelModelDownload(progress.id);
    setProgress(null);
    setQueueInfo(null);
    toastStore.push('已暂停/取消下载（已保留 .part 断点文件，下次可续传）。', 'info');
  };

  const cleanupParts = async () => {
    if (typeof window.llama?.cleanupPartFiles !== 'function') return;
    const result = await window.llama.cleanupPartFiles();
    if (result.removedCount > 0) {
      toastStore.push(`已清理 ${result.removedCount} 个残留 .part 文件，释放 ${result.freedMB} MB。`, 'success');
    } else {
      toastStore.push('未发现未完成的 .part 断点残留文件。', 'info');
    }
  };

  if (!open) return null;

  return (
    <div className="s-model-modal" role="dialog" aria-modal="true" aria-label="在线下载 GGUF 模型">
      <section className="s-downloader">
        <header>
          <div>
            <h2>在线下载 GGUF 模型</h2>
            <p>直连 HuggingFace / HF-Mirror 检索并断点续传至本地模型目录</p>
          </div>
          <div className="s-downloader-head-actions">
            <div className="s-mode-switch" role="tablist" aria-label="下载源">
              <button type="button" className={source === 'hf-mirror' ? 'active' : ''} onClick={() => setSource('hf-mirror')}>
                HF-Mirror
              </button>
              <button type="button" className={source === 'modelscope' ? 'active' : ''} onClick={() => setSource('modelscope')}>
                魔搭 ModelScope
              </button>
              <button type="button" className={source === 'huggingface' ? 'active' : ''} onClick={() => setSource('huggingface')}>
                HuggingFace
              </button>
            </div>
            <button type="button" className="s-icon-btn-sm" title="清理未完成的 .part 断点残留文件" aria-label="清理残留 .part 文件" onClick={() => void cleanupParts()}>
              <UiIcon name="trash" size={14} />
            </button>
            <button type="button" className="s-close" aria-label="关闭下载器" onClick={onClose}>
              <UiIcon name="close" size={18} />
            </button>
          </div>
        </header>

        <div className="s-downloader-bar">
          <input
            type="text"
            value={searchText}
            placeholder="搜索模型关键词，或直接粘贴 HF / 魔搭 仓库链接与 org/repo"
            onChange={(event) => setSearchText(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') void runSearch();
            }}
          />
          <button type="button" className="primary" disabled={searching} onClick={() => void runSearch()}>
            <UiIcon name="search" size={14} />
            {searching ? '搜索中…' : '搜索'}
          </button>
        </div>

        <div className="s-downloader-meta">
          <div className="s-quick-chips">
            {quickQueries.map((q) => (
              <button key={q} type="button" className="s-chip" onClick={() => void runSearch(q)}>
                {q}
              </button>
            ))}
          </div>
          <label className="s-downloader-dir">
            <span>保存到</span>
            <select value={targetDir} onChange={(event) => setTargetDir(event.target.value)}>
              {!directories.length && <option value="">请先添加本地模型目录</option>}
              {directories.map((dir) => (
                <option key={dir} value={dir}>{dir}</option>
              ))}
            </select>
          </label>
        </div>

        {error && <div className="s-command-error">{error}</div>}

        <div className="s-downloader-body">
          <div className="s-downloader-col">
            <div className="s-downloader-col-title">模型仓库 ({repos.length})</div>
            <div className="s-downloader-list">
              {repos.map((repo) => (
                <button
                  key={repo.id}
                  type="button"
                  className={`s-downloader-item ${selectedRepo === repo.id ? 'active' : ''}`}
                  onClick={() => void selectRepo(repo.id)}
                >
                  <strong title={repo.id}>{repo.id}</strong>
                  <small>↓ {repo.downloads.toLocaleString()} · ★ {repo.likes.toLocaleString()}</small>
                </button>
              ))}
              {!repos.length && !searching && <div className="s-downloader-empty">输入关键词或点击上方推荐标签开始检索</div>}
            </div>
          </div>

          <div className="s-downloader-col">
            <div className="s-downloader-col-title">GGUF 文件 ({files.length})</div>
            <div className="s-downloader-list">
              {filesLoading && <div className="s-downloader-empty">正在获取仓库文件列表…</div>}
              {!filesLoading && files.map((file) => {
                const badge = isRecommendedQuant(file);
                return (
                <div key={file.path} className="s-downloader-file">
                  <div className="s-downloader-file-info">
                    <strong title={file.filename}>{file.filename}</strong>
                    <div className="s-model-tags">
                      <span className="s-tag accent">{file.quant}</span>
                      {badge && <span className={`s-tag ${badge === '推荐' ? 'fit-optimal' : ''}`}>{badge}</span>}
                      <span className="s-tag">{file.sizeGB} GB</span>
                      {file.shardCount && file.shardCount > 1 && <span className="s-tag">{file.shardCount} 分片整组下载</span>}
                    </div>
                  </div>
                  <button
                    type="button"
                    className="s-icon-btn-sm primary"
                    title="下载 / 断点续传"
                    aria-label={`下载 ${file.filename}`}
                    disabled={Boolean(progress) || !directories.length}
                    onClick={() => void startDownload(file)}
                  >
                    <UiIcon name="download" size={14} />
                  </button>
                </div>
                );
              })}
              {!filesLoading && !files.length && (
                <div className="s-downloader-empty">{selectedRepo ? '未找到 .gguf 文件' : '点击左侧仓库查看可选量化版本'}</div>
              )}
            </div>
          </div>
        </div>

        {progress && (
          <div className="s-download-progress">
            <div className="s-mem-budget-head">
              <strong>
                {queueInfo ? `[分片 ${queueInfo.index}/${queueInfo.total}] ` : ''}
                正在下载：{progress.filename}
              </strong>
              <small>
                {progress.percent}% · {fmtGB(progress.receivedBytes)} / {fmtGB(progress.totalBytes)} · {fmtSpeed(progress.speedBps)}
              </small>
              <button type="button" className="danger s-icon-btn-sm" title="暂停/取消下载" aria-label="暂停/取消下载" onClick={() => void cancelDownload()}>
                <UiIcon name="stop" size={13} />
              </button>
            </div>
            <div className="s-progress-track">
              <div className="s-progress-fill" style={{ width: `${progress.percent}%` }} />
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
