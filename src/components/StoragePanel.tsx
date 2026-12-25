import { useCallback, useEffect, useState } from 'react';
import type { StorageCategoryId, StorageReport } from '../types';
import UiIcon from '../UiIcon';
import { useI18n } from '../i18n-context';

const CHAT_SESSIONS_KEY = 'llamadeck_chat_sessions_v1';

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function measureLocalChatBytes(): number {
  try {
    const raw = window.localStorage?.getItem(CHAT_SESSIONS_KEY) || '';
    if (!raw) return 0;
    return typeof TextEncoder !== 'undefined' ? new TextEncoder().encode(raw).length : raw.length * 2;
  } catch {
    return 0;
  }
}

const STORAGE_META: Record<'zh-CN' | 'en', Record<StorageCategoryId | 'chatHistory', { label: string; desc: string }>> = {
  'zh-CN': {
    cache: { label: '界面与渲染缓存', desc: 'Chromium 缓存与着色器缓存，清理不影响设置与对话' },
    logs: { label: '运行日志', desc: 'server.log 及轮转历史日志文件' },
    updates: { label: '应用更新安装包', desc: '更新目录中已下载的更新压缩包' },
    partFiles: { label: '未完成模型下载缓存', desc: '模型目录中残留的 .part 断点临时文件' },
    chatHistory: { label: '测试台本地对话记录', desc: '保存在本地的测试台会话与测速上下文' },
    benchmarks: { label: '测速历史记录', desc: 'benchmarks.json 中保存的历史吞吐基准数据' },
    backups: { label: '自动配置备份', desc: '保存配置时自动生成的 .backup 副本' },
    engines: { label: '便携内置引擎', desc: '便携目录内的 llama.cpp 引擎文件' },
    config: { label: '核心配置与运行数据', desc: 'settings.json、presets.json 及窗口状态等核心数据' },
  },
  en: {
    cache: { label: 'UI & Renderer Cache', desc: 'Chromium HTTP & shader caches; safe to clear without losing settings' },
    logs: { label: 'Runtime Logs', desc: 'server.log and rotated historical log files' },
    updates: { label: 'App Update Packages', desc: 'Downloaded portable update archives' },
    partFiles: { label: 'Incomplete Model Downloads', desc: 'Leftover .part resume files in model directories' },
    chatHistory: { label: 'Playground Local Sessions', desc: 'Locally saved Playground conversations and metrics' },
    benchmarks: { label: 'Benchmark History', desc: 'Historical throughput records stored in benchmarks.json' },
    backups: { label: 'Automatic Config Backups', desc: 'Auto-generated .backup snapshots of settings & presets' },
    engines: { label: 'Portable Engines', desc: 'llama.cpp engines stored inside the portable data folder' },
    config: { label: 'Core Config & Runtime Data', desc: 'settings.json, presets.json, and window state' },
  },
};

export default function StoragePanel() {
  const { t, lang } = useI18n();
  const isEn = lang === 'en';
  const metaMap = STORAGE_META[isEn ? 'en' : 'zh-CN'];
  const [storageReport, setStorageReport] = useState<StorageReport | null>(null);
  const [storageLoading, setStorageLoading] = useState(false);
  const [storageCleaning, setStorageCleaning] = useState<string>('');
  const [storageMessage, setStorageMessage] = useState('');
  const [localChatBytes, setLocalChatBytes] = useState(() => (typeof window !== 'undefined' ? measureLocalChatBytes() : 0));

  const inspectStorageData = useCallback(async () => {
    setLocalChatBytes(measureLocalChatBytes());
    if (typeof window.llama?.inspectStorage !== 'function') return;
    setStorageLoading(true);
    try {
      setStorageReport(await window.llama.inspectStorage());
    } catch (err) {
      setStorageMessage(`${isEn ? 'Scan failed' : '扫描失败'}：${String(err)}`);
    } finally {
      setStorageLoading(false);
    }
  }, [isEn]);

  useEffect(() => {
    void inspectStorageData();
  }, [inspectStorageData]);

  const runCleanStorage = async (targets: (StorageCategoryId | 'chatHistory')[]) => {
    if (!targets.length) return;
    setStorageCleaning(targets.length === 1 ? targets[0] : 'all');
    setStorageMessage('');
    let freed = 0;
    try {
      if (targets.includes('chatHistory')) {
        freed += measureLocalChatBytes();
        try { window.localStorage?.removeItem(CHAT_SESSIONS_KEY); } catch {}
        setLocalChatBytes(0);
      }
      const diskTargets = targets.filter((item): item is StorageCategoryId => item !== 'chatHistory');
      if (diskTargets.length && typeof window.llama?.cleanStorage === 'function') {
        const res = await window.llama.cleanStorage(diskTargets);
        freed += res.freedBytes;
        setStorageReport(res.report);
      } else {
        await inspectStorageData();
      }
      setStorageMessage(
        freed > 0
          ? (isEn ? `Cleanup finished, freed ${formatBytes(freed)}` : `清理完成，共释放 ${formatBytes(freed)}`)
          : (isEn ? 'Selected items cleaned' : '所选项目已清理'),
      );
    } catch (err) {
      setStorageMessage(`${isEn ? 'Cleanup failed' : '清理失败'}：${String(err)}`);
    } finally {
      setStorageCleaning('');
    }
  };

  return (
    <section className="s-card s-settings-section">
      <div className="s-section-heading">
        <div>
          <h2 className="s-section-title"><UiIcon name="hard-drive" />{isEn ? 'Storage Usage & Cleanup' : '空间占用与清理'}</h2>
          <p className="s-settings-desc">
            {isEn
              ? 'Inspect portable data, cache, logs, and local model library footprint, and safely clean redundant files.'
              : '查看便携数据目录、缓存、日志与本地模型库占用，安全清理冗余文件。'}
          </p>
        </div>
        <div className="s-settings-buttons">
          <button
            type="button"
            className="primary"
            disabled={storageLoading || Boolean(storageCleaning) || ((storageReport?.cleanableBytes ?? 0) + localChatBytes <= 0)}
            onClick={() => {
              const targets: (StorageCategoryId | 'chatHistory')[] = (storageReport?.items ?? [])
                .filter((item) => item.cleanable && item.bytes > 0)
                .map((item) => item.id);
              if (localChatBytes > 0) targets.push('chatHistory');
              void runCleanStorage(targets);
            }}
          >
            <UiIcon name="trash" size={14} />
            {storageCleaning === 'all' ? (isEn ? 'Cleaning...' : '清理中...') : (isEn ? 'Clean All Safe Items' : '一键清理可清理项')}
          </button>
          <button type="button" disabled={storageLoading} onClick={() => void inspectStorageData()}>
            <UiIcon name="refresh" size={14} />
            {storageLoading ? (isEn ? 'Scanning...' : '扫描中...') : (isEn ? 'Rescan' : '重新扫描')}
          </button>
          <button type="button" onClick={() => void window.llama?.openDataDir?.()}>
            <UiIcon name="folder" size={14} />
            {t.settings.openDataDir}
          </button>
        </div>
      </div>

      <div className="s-storage-overview">
        <div className="s-storage-metric">
          <span>{isEn ? 'App Data Footprint' : '应用数据占用'}</span>
          <strong>{storageReport ? formatBytes(storageReport.totalBytes + localChatBytes) : '—'}</strong>
          <small>{isEn ? `Cleanable ${formatBytes((storageReport?.cleanableBytes ?? 0) + localChatBytes)}` : `可安全清理 ${formatBytes((storageReport?.cleanableBytes ?? 0) + localChatBytes)}`}</small>
        </div>
        <div className="s-storage-metric">
          <span>{isEn ? 'Local Model Library' : '本地模型库占用'}</span>
          <strong>{storageReport ? formatBytes(storageReport.modelsSummary.bytes) : '—'}</strong>
          <small>
            {storageReport
              ? (isEn
                  ? `${storageReport.modelsSummary.files} GGUF · ${storageReport.modelsSummary.dirCount} dirs (read-only)`
                  : `${storageReport.modelsSummary.files} 个 GGUF · ${storageReport.modelsSummary.dirCount} 个目录（仅统计）`)
              : (isEn ? 'Read-only summary; models are never deleted here' : '仅统计，不会在此删除模型')}
          </small>
        </div>
      </div>

      {storageReport && (storageReport.totalBytes + localChatBytes) > 0 && (
        <div className="s-storage-bar" role="img" aria-label={isEn ? 'Storage breakdown' : '应用数据空间分布'}>
          {[
            ...storageReport.items,
            ...(localChatBytes > 0 ? [{ id: 'chatHistory' as const, bytes: localChatBytes, files: 1, cleanable: true, color: '#3d9e96' }] : []),
          ]
            .filter((item) => item.bytes > 0)
            .map((item) => {
              const total = storageReport.totalBytes + localChatBytes;
              const pct = Math.max(1.5, (item.bytes / total) * 100);
              return (
                <span
                  key={item.id}
                  style={{ width: `${pct}%`, background: item.color }}
                  title={`${metaMap[item.id].label}：${formatBytes(item.bytes)}`}
                />
              );
            })}
        </div>
      )}

      {storageMessage && (
        <div className="s-storage-notice" role="status">
          <UiIcon name="check" size={14} />
          <span>{storageMessage}</span>
        </div>
      )}

      <div className="s-setting-list s-storage-list">
        {[
          ...(storageReport?.items ?? [
            { id: 'cache' as const, bytes: 0, files: 0, cleanable: true, color: '#466ea8' },
            { id: 'logs' as const, bytes: 0, files: 0, cleanable: true, color: '#2a7b76' },
            { id: 'updates' as const, bytes: 0, files: 0, cleanable: true, color: '#6d64a8' },
            { id: 'partFiles' as const, bytes: 0, files: 0, cleanable: true, color: '#a86b3d' },
            { id: 'benchmarks' as const, bytes: 0, files: 0, cleanable: true, color: '#a8586e' },
            { id: 'backups' as const, bytes: 0, files: 0, cleanable: true, color: '#7c8a88' },
            { id: 'engines' as const, bytes: 0, files: 0, cleanable: false, color: '#52796f' },
            { id: 'config' as const, bytes: 0, files: 0, cleanable: false, color: '#94a3b8' },
          ]),
          { id: 'chatHistory' as const, bytes: localChatBytes, files: localChatBytes > 0 ? 1 : 0, cleanable: true, color: '#3d9e96' },
        ].map((item) => {
          const meta = metaMap[item.id];
          const busy = storageCleaning === item.id || storageCleaning === 'all';
          return (
            <div key={item.id} className="s-setting-row s-storage-row">
              <div className="s-storage-row-info">
                <i className="s-storage-dot" style={{ background: item.color }} aria-hidden="true" />
                <div className="s-setting-row-text">
                  <strong>
                    {meta.label}
                    {item.files > 0 && <span className="s-storage-count">{item.files} {isEn ? 'items' : '项'}</span>}
                  </strong>
                  <small>{meta.desc}</small>
                </div>
              </div>
              <div className="s-storage-row-right">
                <span className="s-storage-size">{formatBytes(item.bytes)}</span>
                {item.cleanable ? (
                  <button
                    type="button"
                    className="s-storage-clean-btn"
                    disabled={item.bytes <= 0 || Boolean(storageCleaning)}
                    onClick={() => void runCleanStorage([item.id])}
                  >
                    {busy ? (isEn ? 'Cleaning' : '清理中') : (isEn ? 'Clean' : '清理')}
                  </button>
                ) : (
                  <span className="s-tag">{isEn ? 'Core Data' : '核心数据'}</span>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
