import { useCallback, useEffect, useState } from 'react';
import type { AppInfo, AppUpdateInfo, Diagnostic, Engine, HardwareSnapshot, Language, Preset, Settings, StorageCategoryId, StorageReport, ThemeColor } from './types';
import UiIcon, { type UiIconName } from './UiIcon';
import { useI18n } from './i18n-context';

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

const STORAGE_META: Record<StorageCategoryId | 'chatHistory', { label: string; desc: string }> = {
  cache: { label: '界面与渲染缓存', desc: 'Chromium 缓存与着色器缓存，清理不影响设置与对话' },
  logs: { label: '运行日志', desc: 'server.log 及轮转历史日志文件' },
  updates: { label: '应用更新安装包', desc: '便携数据目录 updates 中已下载的更新压缩包' },
  partFiles: { label: '未完成模型下载缓存', desc: '模型目录中残留的 .part 断点临时文件' },
  chatHistory: { label: '测试台本地对话记录', desc: '保存在本地的测试台会话与测速上下文' },
  benchmarks: { label: '测速历史记录', desc: 'benchmarks.json 中保存的历史吞吐基准数据' },
  backups: { label: '自动配置备份', desc: '保存配置时自动生成的 .backup 副本' },
  engines: { label: '便携内置引擎', desc: '应用内下载到便携目录的 llama.cpp 引擎文件' },
  config: { label: '核心配置与运行数据', desc: 'settings.json、presets.json 及窗口状态等核心数据' },
};

type SettingsTab = 'general' | 'paths' | 'diagnostics' | 'data' | 'about';

const colors: { id: ThemeColor; label: string; desc: string; lightBg: string; darkBg: string; accent: string; darkAccent: string }[] = [
  { id: 'teal', label: '青岚', desc: '淡雅青灰', lightBg: '#f4f6f6', darkBg: '#121616', accent: '#2a7b76', darkAccent: '#3d9e96' },
  { id: 'blue', label: '晴空', desc: '雾感灰蓝', lightBg: '#f4f6f9', darkBg: '#12151c', accent: '#466ea8', darkAccent: '#5b88c8' },
  { id: 'amber', label: '暖砂', desc: '浅麦陶土', lightBg: '#f6f3ee', darkBg: '#171412', accent: '#a86b3d', darkAccent: '#c48350' },
  { id: 'violet', label: '暮紫', desc: '柔雾鸢尾', lightBg: '#f5f4f8', darkBg: '#14131b', accent: '#6d64a8', darkAccent: '#8980c9' },
  { id: 'rose', label: '绯樱', desc: '浅烟豆沙', lightBg: '#f6f3f4', darkBg: '#171315', accent: '#a8586e', darkAccent: '#c47088' },
];

type SettingsViewProps = {
  settings: Settings;
  engines: Engine[];
  activeEngineId?: string;
  hardware?: HardwareSnapshot | null;
  presets: Preset[];
  theme: 'light' | 'dark';
  themeColor: ThemeColor;
  initialTab?: SettingsTab;
  onThemeToggle: () => void;
  onThemeColor: (color: ThemeColor) => void;
  onLanguageChange: (language: Language) => void;
  onToggleMinimizeToTray: (enabled: boolean) => void;
  onToggleAutoRestart: (enabled: boolean) => void;
  onToggleDesktopNotifications: (enabled: boolean) => void;
  onChangeGpuTempAlert: (tempC: number) => void;
  onChangeAutoStart: (presetId: string) => void;
  onAddEngine: () => void;
  onRegisterEngine?: (engine: Engine) => void;
  onSelectEngine?: (engineId: string) => void;
  onRemoveEngine: (engine: Engine) => void;
  onAddModels: () => void;
  onRemoveModels: (directory: string) => void;
  onChangeDownloadDir?: (kind: 'engine' | 'model' | 'update', directory: string) => void;
  onExportSettings: () => void;
  onImportSettings: () => void;
  onExportWorkspace: () => void;
  onImportWorkspace: () => void;
  onOpenReleasePage: () => void;
  onRestoreBackup: () => void;
  onResetSettings: () => void;
};

function SettingToggleRow({
  title,
  desc,
  checked,
  onChange,
}: {
  title: string;
  desc?: string;
  checked: boolean;
  onChange: (next: boolean) => void;
}) {
  const split = !desc ? title.match(/^(.+?)\s*[（(](.+)[）)]$/) : null;
  const mainTitle = split ? split[1].trim() : title;
  const subDesc = desc ?? (split ? split[2].trim() : undefined);
  return (
    <div className="s-setting-row">
      <div className="s-setting-row-text">
        <strong>{mainTitle}</strong>
        {subDesc && <small>{subDesc}</small>}
      </div>
      <label className="s-param-switch">
        <input type="checkbox" aria-label={title} checked={checked} onChange={(event) => onChange(event.target.checked)} />
        <span aria-hidden="true" />
      </label>
    </div>
  );
}

export default function SettingsView({
  settings,
  engines,
  activeEngineId,
  hardware,
  presets,
  theme,
  themeColor,
  initialTab = 'general',
  onThemeToggle,
  onThemeColor,
  onLanguageChange,
  onToggleMinimizeToTray,
  onToggleAutoRestart,
  onToggleDesktopNotifications,
  onChangeGpuTempAlert,
  onChangeAutoStart,
  onAddEngine,
  onRegisterEngine,
  onSelectEngine,
  onRemoveEngine,
  onAddModels,
  onRemoveModels,
  onChangeDownloadDir,
  onExportSettings,
  onImportSettings,
  onExportWorkspace,
  onImportWorkspace,
  onOpenReleasePage,
  onRestoreBackup,
  onResetSettings,
}: SettingsViewProps) {
  const { t } = useI18n();
  const [tab, setTab] = useState<SettingsTab>(initialTab);
  const [diagnostics, setDiagnostics] = useState<Diagnostic[]>([]);
  const [diagLoading, setDiagLoading] = useState(false);
  const [releaseInfo, setReleaseInfo] = useState<{ tag: string; url: string; publishedAt: string; assets?: { name: string; url: string; sizeMB: number }[] } | null>(null);
  const [releaseChecking, setReleaseChecking] = useState(false);
  const [downloadingAsset, setDownloadingAsset] = useState('');
  const [engineDownloadProgress, setEngineDownloadProgress] = useState<{ name: string; phase: 'downloading' | 'extracting' | 'done'; percent: number; speedBps: number } | null>(null);
  const [releaseError, setReleaseError] = useState('');
  const [loginAutoStart, setLoginAutoStart] = useState(false);
  const [appInfo, setAppInfo] = useState<AppInfo | null>(null);
  const [updateInfo, setUpdateInfo] = useState<AppUpdateInfo | null>(null);
  const [updateChecking, setUpdateChecking] = useState(false);
  const [updateError, setUpdateError] = useState('');
  const [updateProgress, setUpdateProgress] = useState<number | null>(null);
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
      setStorageMessage(`扫描失败：${String(err)}`);
    } finally {
      setStorageLoading(false);
    }
  }, []);

  useEffect(() => {
    if (tab === 'data') void inspectStorageData();
  }, [tab, inspectStorageData]);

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
      const diskTargets = targets.filter((t): t is StorageCategoryId => t !== 'chatHistory');
      if (diskTargets.length && typeof window.llama?.cleanStorage === 'function') {
        const res = await window.llama.cleanStorage(diskTargets);
        freed += res.freedBytes;
        setStorageReport(res.report);
      } else {
        await inspectStorageData();
      }
      setStorageMessage(freed > 0 ? `清理完成，共释放 ${formatBytes(freed)}` : '所选项目已清理');
    } catch (err) {
      setStorageMessage(`清理失败：${String(err)}`);
    } finally {
      setStorageCleaning('');
    }
  };

  useEffect(() => {
    if (typeof window.llama?.onAppUpdateProgress !== 'function') return;
    return window.llama.onAppUpdateProgress((p) => setUpdateProgress(p.percent));
  }, []);

  useEffect(() => {
    if (typeof window.llama?.onEngineDownloadProgress !== 'function') return;
    return window.llama.onEngineDownloadProgress((p) => setEngineDownloadProgress(p));
  }, []);

  const downloadAppUpdate = async () => {
    if (!updateInfo?.assetUrl || !updateInfo.assetName || typeof window.llama?.downloadAppUpdate !== 'function') return;
    setUpdateProgress(0);
    setUpdateError('');
    try {
      await window.llama.downloadAppUpdate({ name: updateInfo.assetName, url: updateInfo.assetUrl });
    } catch (err) {
      setUpdateError(String(err));
    } finally {
      setUpdateProgress(null);
    }
  };

  useEffect(() => {
    window.llama?.getLoginAutoStart?.().then(setLoginAutoStart).catch(() => {});
    window.llama?.getAppInfo?.().then(setAppInfo).catch(() => {});
  }, []);

  const toggleLoginAutoStart = async (enabled: boolean) => {
    if (typeof window.llama?.setLoginAutoStart !== 'function') return;
    const actual = await window.llama.setLoginAutoStart(enabled);
    setLoginAutoStart(actual);
  };

  const downloadAsset = async (asset: { name: string; url: string }) => {
    if (typeof window.llama?.downloadEngineRelease !== 'function') return;
    setDownloadingAsset(asset.name);
    setEngineDownloadProgress({ name: asset.name, phase: 'downloading', percent: 0, speedBps: 0 });
    setReleaseError('');
    try {
      const engine = await window.llama.downloadEngineRelease(asset);
      if (engine && onRegisterEngine) onRegisterEngine(engine);
      if (engine?.valid && onSelectEngine) onSelectEngine(engine.id);
    } catch (error) {
      setReleaseError(String(error));
    } finally {
      setDownloadingAsset('');
      setEngineDownloadProgress(null);
    }
  };

  const cancelEngineDownload = async () => {
    if (typeof window.llama?.cancelEngineDownload === 'function') {
      await window.llama.cancelEngineDownload();
    }
  };

  const checkRelease = async () => {
    if (typeof window.llama?.checkEngineRelease !== 'function') return;
    setReleaseChecking(true);
    setReleaseError('');
    try {
      setReleaseInfo(await window.llama.checkEngineRelease());
    } catch (error) {
      setReleaseError(String(error));
    } finally {
      setReleaseChecking(false);
    }
  };

  const checkAppUpdate = async () => {
    if (typeof window.llama?.checkAppUpdate !== 'function') return;
    setUpdateChecking(true);
    setUpdateError('');
    try {
      setUpdateInfo(await window.llama.checkAppUpdate());
    } catch (error) {
      setUpdateError(String(error));
    } finally {
      setUpdateChecking(false);
    }
  };

  const openExternal = (url: string) => {
    if (typeof window.llama?.openExternalUrl === 'function') {
      void window.llama.openExternalUrl(url);
    }
  };

  const runDiagnostics = async () => {
    if (typeof window.llama?.runDiagnostics !== 'function') return;
    setDiagLoading(true);
    try {
      setDiagnostics(await window.llama.runDiagnostics());
    } finally {
      setDiagLoading(false);
    }
  };

  const exportDiagnostics = async () => {
    if (!diagnostics.length || typeof window.llama?.exportDiagnostics !== 'function') return;
    await window.llama.exportDiagnostics(diagnostics);
  };

  const navItems: { id: SettingsTab; icon: UiIconName; label: string; badge?: string; dot?: boolean }[] = [
    { id: 'general', icon: 'palette', label: t.settings.tabGeneral },
    { id: 'paths', icon: 'folder', label: t.settings.tabPaths, badge: String(engines.length + settings.modelDirectories.length) },
    { id: 'diagnostics', icon: 'activity', label: t.settings.tabDiagnostics },
    { id: 'data', icon: 'transfer', label: t.settings.tabData },
    { id: 'about', icon: 'info', label: t.settings.tabAbout, dot: Boolean(updateInfo?.hasUpdate) },
  ];

  const versionText = appInfo?.version ? `v${appInfo.version}` : 'v0.5.0';

  return (
    <div className="s-settings-shell">
      <nav className="s-settings-nav" role="tablist" aria-label="设置分类">
        {navItems.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={tab === item.id}
            className={`s-settings-nav-item ${tab === item.id ? 'active' : ''}`}
            onClick={() => setTab(item.id)}
          >
            <UiIcon name={item.icon} size={15} />
            <span className="s-settings-nav-label">{item.label}</span>
            {item.badge && <span className="s-nav-badge">{item.badge}</span>}
            {item.dot && <span className="s-preset-dot" aria-label="有可用更新" />}
          </button>
        ))}
      </nav>

      <div className="s-settings-pane">
        {tab === 'general' && (
          <>
            <section className="s-card s-settings-section">
              <div className="s-settings-head s-settings-head-row">
                <div>
                  <h2 className="s-section-title"><UiIcon name="palette" />{t.settings.appearanceTitle}</h2>
                  <p>{t.settings.appearanceDesc}</p>
                </div>
                <div className="s-mode-switch" role="group" aria-label={t.settings.darkMode}>
                  <button
                    type="button"
                    className={theme === 'light' ? 'active' : ''}
                    aria-pressed={theme === 'light'}
                    onClick={() => { if (theme !== 'light') onThemeToggle(); }}
                  >
                    <UiIcon name="sun" size={13} />
                    <span>{t.settings.lightMode}</span>
                  </button>
                  <button
                    type="button"
                    className={theme === 'dark' ? 'active' : ''}
                    aria-pressed={theme === 'dark'}
                    onClick={() => { if (theme !== 'dark') onThemeToggle(); }}
                  >
                    <UiIcon name="moon" size={13} />
                    <span>{t.settings.darkMode}</span>
                  </button>
                </div>
              </div>
              <div className="s-theme-options">
                {colors.map((item) => {
                  const previewBg = theme === 'dark' ? item.darkBg : item.lightBg;
                  const previewAccent = theme === 'dark' ? item.darkAccent : item.accent;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      className={`s-theme-option ${themeColor === item.id ? 'active' : ''}`}
                      onClick={() => onThemeColor(item.id)}
                      aria-pressed={themeColor === item.id}
                    >
                      <span className="s-theme-preview" style={{ background: previewBg }}>
                        <i style={{ background: previewAccent }} />
                      </span>
                      <span className="s-theme-meta">
                        <b>{item.label}</b>
                        <small>{item.desc}</small>
                      </span>
                      {themeColor === item.id && <UiIcon name="check" size={14} />}
                    </button>
                  );
                })}
              </div>
              <div className="s-setting-list">
                <div className="s-setting-row">
                  <div className="s-setting-row-text">
                    <strong>{t.settings.languageLabel}</strong>
                  </div>
                  <select
                    aria-label={t.settings.languageLabel}
                    value={settings.language || 'zh-CN'}
                    onChange={(event) => onLanguageChange(event.target.value as Language)}
                  >
                    <option value="zh-CN">简体中文</option>
                    <option value="en">English</option>
                  </select>
                </div>
                <div className="s-setting-row">
                  <div className="s-setting-row-text">
                    <strong>{t.settings.autoStartPreset}</strong>
                  </div>
                  <select
                    aria-label={t.settings.autoStartPreset}
                    value={settings.autoStartPresetId || ''}
                    onChange={(event) => onChangeAutoStart(event.target.value)}
                  >
                    <option value="">{t.settings.autoStartOff}</option>
                    {presets.map((item) => (
                      <option key={item.id} value={item.id}>{item.name}</option>
                    ))}
                  </select>
                </div>
              </div>
            </section>

            <section className="s-card s-settings-section">
              <div className="s-settings-head">
                <h2 className="s-section-title"><UiIcon name="shield" />{t.settings.behaviorTitle}</h2>
                <p>{t.settings.behaviorDesc}</p>
              </div>
              <div className="s-setting-list">
                <SettingToggleRow
                  title={t.settings.minimizeToTray}
                  checked={Boolean(settings.minimizeToTray)}
                  onChange={onToggleMinimizeToTray}
                />
                <SettingToggleRow
                  title={t.settings.loginAutoStart}
                  checked={loginAutoStart}
                  onChange={(enabled) => void toggleLoginAutoStart(enabled)}
                />
                <SettingToggleRow
                  title={t.settings.autoRestartOnCrash}
                  checked={Boolean(settings.autoRestartOnCrash)}
                  onChange={onToggleAutoRestart}
                />
                <SettingToggleRow
                  title={t.settings.desktopNotifications}
                  checked={settings.desktopNotifications !== false}
                  onChange={onToggleDesktopNotifications}
                />
                <div className="s-setting-row">
                  <div className="s-setting-row-text">
                    <strong>{t.settings.gpuTempAlert}</strong>
                  </div>
                  <select
                    aria-label={t.settings.gpuTempAlert}
                    value={String(settings.gpuTempAlertC ?? 85)}
                    onChange={(event) => onChangeGpuTempAlert(Number(event.target.value))}
                  >
                    <option value="0">{t.settings.gpuTempAlertOff}</option>
                    <option value="75">75 °C</option>
                    <option value="80">80 °C</option>
                    <option value="85">85 °C</option>
                    <option value="90">90 °C</option>
                    <option value="95">95 °C</option>
                  </select>
                </div>
              </div>
            </section>
          </>
        )}

        {tab === 'paths' && (
          <>
            <section className="s-card s-directory-card">
              <div className="s-section-heading">
                <h2 className="s-section-title"><UiIcon name="engine" />{t.settings.engineDirTitle}</h2>
                <div className="s-settings-buttons">
                  <button type="button" className="s-inline-link" disabled={releaseChecking} onClick={() => void checkRelease()}>
                    <UiIcon name="refresh" size={13} />
                    {releaseChecking ? t.common.checking : t.settings.checkUpdate}
                  </button>
                  <button type="button" className="s-inline-link" onClick={onOpenReleasePage} title="llama.cpp GitHub Releases">
                    {t.settings.releasePage}<UiIcon name="external" size={13} />
                  </button>
                  <button type="button" className="primary" onClick={onAddEngine}>
                    <UiIcon name="folder-plus" size={15} />
                    {t.settings.addEngine}
                  </button>
                </div>
              </div>
              {releaseInfo && (() => {
                const activeEng = engines.find((e) => e.id === activeEngineId) || engines[0];
                const parseBuild = (s?: string) => {
                  if (!s) return 0;
                  const m = s.match(/(?:^|[\s_-])b(\d{3,6})(?:\b|[_-])/i) || s.match(/version:\s*(\d{3,6})\b/i);
                  return m ? Number(m[1]) : 0;
                };
                const assetTag = releaseInfo.assets?.map((a) => a.name.match(/llama-(b\d+)-/i)?.[1]).find(Boolean) || '';
                const displayTag = /^b\d+/i.test(releaseInfo.tag) ? releaseInfo.tag : (assetTag || releaseInfo.tag);
                const latestBuild = parseBuild(displayTag);
                const curBuild = parseBuild(activeEng?.name) || parseBuild(activeEng?.path) || parseBuild(activeEng?.version);
                const statusBadge = latestBuild && curBuild
                  ? latestBuild > curBuild
                    ? { cls: 'accent', text: `可更新（当前 b${curBuild} → b${latestBuild}）` }
                    : { cls: '', text: `已是最新（b${curBuild}）` }
                  : null;
                return (
                <div className="s-release-box" role="status">
                  <div className="s-release-banner">
                    <span>
                      最新版本：<strong>{displayTag}</strong>
                      {releaseInfo.publishedAt ? ` · ${new Date(releaseInfo.publishedAt).toLocaleDateString()}` : ''}
                      {statusBadge && <span className={`s-tag ${statusBadge.cls}`}>{statusBadge.text}</span>}
                    </span>
                    <button type="button" onClick={onOpenReleasePage}>{t.settings.releasePage}</button>
                  </div>
                  {Boolean(releaseInfo.assets?.length) && (() => {
                    const gpuNames = (hardware?.gpus || []).map((g) => `${g.vendor} ${g.name}`.toLowerCase()).join(' ');
                    const preferKind = /nvidia|rtx|gtx|geforce|quadro|tesla/.test(gpuNames)
                      ? 'cuda'
                      : /amd|radeon|intel|arc/.test(gpuNames)
                        ? 'vulkan'
                        : 'cpu';
                    const isRecommended = (assetName: string) => {
                      const lower = assetName.toLowerCase();
                      if (lower.startsWith('cudart-')) return false;
                      if (preferKind === 'cuda') return lower.includes('cuda');
                      if (preferKind === 'vulkan') return lower.includes('vulkan');
                      return lower.includes('cpu') || lower.includes('avx2');
                    };
                    const sortedAssets = [...releaseInfo.assets!].sort((a, b) => Number(isRecommended(b.name)) - Number(isRecommended(a.name)));
                    return (
                    <div className="s-release-assets">
                      {engineDownloadProgress && (
                        <div className="s-download-progress">
                          <div className="s-section-heading">
                            <small>
                              {engineDownloadProgress.phase === 'extracting'
                                ? `正在解压并校验 ${engineDownloadProgress.name}…`
                                : `正在下载 ${engineDownloadProgress.name} · ${engineDownloadProgress.percent}%${engineDownloadProgress.speedBps > 0 ? ` · ${(engineDownloadProgress.speedBps / 1048576).toFixed(1)} MB/s` : ''}`}
                            </small>
                            {engineDownloadProgress.phase === 'downloading' && (
                              <button type="button" className="s-inline-link" onClick={() => void cancelEngineDownload()}>取消下载</button>
                            )}
                          </div>
                          <div className="s-progress-track">
                            <div className="s-progress-fill" style={{ width: `${engineDownloadProgress.percent}%` }} />
                          </div>
                        </div>
                      )}
                      {preferKind === 'cuda' && (
                        <small className="s-settings-desc">检测到 NVIDIA GPU，已优先推荐 CUDA 构建；若首次运行提示缺少 CUDA DLL，可一并下载对应 cudart 运行库。</small>
                      )}
                      {sortedAssets.map((asset) => {
                        const rec = isRecommended(asset.name);
                        return (
                        <div key={asset.name} className="s-release-asset-row">
                          <span title={asset.name}>
                            {asset.name}
                            {rec && <span className="s-tag accent" style={{ marginLeft: 6 }}>推荐</span>}
                          </span>
                          <small>{asset.sizeMB} MB</small>
                          <button type="button" className={rec ? 'primary' : ''} disabled={Boolean(downloadingAsset)} onClick={() => void downloadAsset(asset)}>
                            {downloadingAsset === asset.name
                              ? (engineDownloadProgress?.phase === 'extracting' ? '解压中…' : `${engineDownloadProgress?.percent ?? 0}%`)
                              : '下载并启用'}
                          </button>
                        </div>
                        );
                      })}
                    </div>
                    );
                  })()}
                </div>
                );
              })()}
              {releaseError && <small className="s-command-error">{releaseError}</small>}
              <div className="s-directory-list">
                {engines.map((engine) => {
                  const isActive = Boolean(activeEngineId && engine.id === activeEngineId);
                  return (
                    <div className={`s-row ${isActive ? 'is-active-engine' : ''}`} key={engine.id}>
                      <span>
                        <b>
                          {engine.name} · {(engine.kind || 'unknown').toUpperCase()}
                          {!engine.valid && ' · Invalid'}
                          {isActive && <span className="s-engine-active-badge">当前使用</span>}
                        </b>
                        <small title={engine.executablePath || engine.path}>{engine.executablePath || engine.path}</small>
                        <small title={engine.version || engine.message}>{engine.version || engine.message}</small>
                      </span>
                      <div className="s-settings-buttons">
                        {onSelectEngine && engine.valid && !isActive && (
                          <button type="button" className="primary" onClick={() => onSelectEngine(engine.id)}>
                            <UiIcon name="check" size={14} />
                            设为当前
                          </button>
                        )}
                        <button type="button" onClick={() => onRemoveEngine(engine)}>{t.common.remove}</button>
                      </div>
                    </div>
                  );
                })}
                {!engines.length && <p className="s-directory-empty">{t.settings.noEngine}</p>}
              </div>
            </section>

            <section className="s-card s-directory-card">
              <div className="s-section-heading">
                <h2 className="s-section-title"><UiIcon name="folder" />{t.settings.modelDirTitle}</h2>
                <button type="button" className="primary" onClick={onAddModels}>
                  <UiIcon name="folder-plus" size={15} />
                  {t.settings.addModelDir}
                </button>
              </div>
              <div className="s-directory-list">
                {settings.modelDirectories.map((directory) => (
                  <div className="s-row" key={directory}>
                    <span>
                      <b title={directory}>{directory.split(/[\\/]/).filter(Boolean).pop() || directory}</b>
                      <small title={directory}>{directory}</small>
                    </span>
                    <button type="button" onClick={() => onRemoveModels(directory)}>{t.common.remove}</button>
                  </div>
                ))}
                {!settings.modelDirectories.length && <p className="s-directory-empty">{t.settings.noModelDir}</p>}
              </div>
            </section>

            <section className="s-card s-directory-card">
              <div className="s-section-heading">
                <div>
                  <h2 className="s-section-title"><UiIcon name="download" />下载目录设置</h2>
                  <p className="s-settings-desc">自定义引擎、模型及应用更新包的默认保存路径，留空则使用默认行为。</p>
                </div>
              </div>
              <div className="s-directory-list">
                {(
                  [
                    {
                      kind: 'engine' as const,
                      title: 'llama.cpp 引擎下载目录',
                      value: settings.engineDownloadDir || '',
                      fallback: `默认：${appInfo?.appRoot ? `${appInfo.appRoot}\\LlamacppEgine` : 'LlamacppEgine'}`,
                    },
                    {
                      kind: 'model' as const,
                      title: 'GGUF 模型默认下载目录',
                      value: settings.modelDownloadDir || '',
                      fallback: settings.modelDirectories[0] ? `默认使用首个模型目录：${settings.modelDirectories[0]}` : '未设置（请先添加模型目录）',
                    },
                    {
                      kind: 'update' as const,
                      title: 'LlamaDeck 更新包下载目录',
                      value: settings.updateDownloadDir || '',
                      fallback: `默认：${appInfo?.dataRoot ? `${appInfo.dataRoot}\\updates` : 'LlamaDeck-data\\updates'}`,
                    },
                  ]
                ).map((item) => (
                  <div className="s-row" key={item.kind}>
                    <span>
                      <b>{item.title}</b>
                      <small title={item.value || item.fallback}>{item.value || item.fallback}</small>
                    </span>
                    <div className="s-settings-buttons">
                      {onChangeDownloadDir && (
                        <button
                          type="button"
                          onClick={async () => {
                            const picked = await window.llama?.pickFolder?.();
                            if (picked) onChangeDownloadDir(item.kind, picked);
                          }}
                        >
                          选择目录
                        </button>
                      )}
                      {(item.value || item.kind === 'engine' || item.kind === 'update' || (item.kind === 'model' && settings.modelDirectories[0])) && (
                        <button
                          type="button"
                          title="在资源管理器中打开"
                          onClick={() => void window.llama?.openDownloadDir?.(item.kind)}
                        >
                          打开
                        </button>
                      )}
                      {item.value && onChangeDownloadDir && (
                        <button type="button" onClick={() => onChangeDownloadDir(item.kind, '')}>恢复默认</button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          </>
        )}

        {tab === 'diagnostics' && (
          <section className="s-card s-settings-section">
            <div className="s-section-heading">
              <div>
                <h2 className="s-section-title"><UiIcon name="activity" />{t.settings.diagnosticsTitle}</h2>
                <p className="s-settings-desc">{t.settings.diagnosticsDesc}</p>
              </div>
              <div className="s-settings-buttons">
                <button type="button" className="primary" disabled={diagLoading} onClick={() => void runDiagnostics()}>
                  <UiIcon name="refresh" size={14} />
                  {diagLoading ? t.common.checking : t.settings.runDiagnostics}
                </button>
                {diagnostics.length > 0 && (
                  <button type="button" onClick={() => void exportDiagnostics()}>
                    {t.settings.exportDiagnostics}
                  </button>
                )}
              </div>
            </div>
            {diagnostics.length > 0 ? (
              <div className="s-diag-list">
                {diagnostics.map((item) => (
                  <div key={item.name} className={`s-diag-item ${item.level}`}>
                    <div>
                      <strong>{item.name}</strong>
                      <span>{item.detail}</span>
                      {item.advice && <small>{item.advice}</small>}
                    </div>
                    <span className={`s-tag ${item.level === 'ok' ? 'accent' : item.level === 'error' ? 'danger' : ''}`}>
                      {item.level === 'ok' ? '正常' : item.level === 'warning' ? '提示' : '异常'}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="s-directory-empty">点击右上角按钮运行一次本机环境、GPU 驱动与便携目录权限检查。</p>
            )}
          </section>
        )}

        {tab === 'data' && (
          <>
            <section className="s-card s-settings-section">
              <div className="s-section-heading">
                <div>
                  <h2 className="s-section-title"><UiIcon name="hard-drive" />空间占用与清理</h2>
                  <p className="s-settings-desc">查看便携数据目录、缓存、日志与本地模型库占用，安全清理冗余文件。</p>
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
                    {storageCleaning === 'all' ? '清理中...' : '一键清理可清理项'}
                  </button>
                  <button type="button" disabled={storageLoading} onClick={() => void inspectStorageData()}>
                    <UiIcon name="refresh" size={14} />
                    {storageLoading ? '扫描中...' : '重新扫描'}
                  </button>
                  <button type="button" onClick={() => void window.llama?.openDataDir?.()}>
                    <UiIcon name="folder" size={14} />
                    {t.settings.openDataDir}
                  </button>
                </div>
              </div>

              <div className="s-storage-overview">
                <div className="s-storage-metric">
                  <span>应用数据占用</span>
                  <strong>{storageReport ? formatBytes(storageReport.totalBytes + localChatBytes) : '—'}</strong>
                  <small>可安全清理 {formatBytes((storageReport?.cleanableBytes ?? 0) + localChatBytes)}</small>
                </div>
                <div className="s-storage-metric">
                  <span>本地模型库占用</span>
                  <strong>{storageReport ? formatBytes(storageReport.modelsSummary.bytes) : '—'}</strong>
                  <small>
                    {storageReport
                      ? `${storageReport.modelsSummary.files} 个 GGUF · ${storageReport.modelsSummary.dirCount} 个目录（仅统计）`
                      : '仅统计，不会在此删除模型'}
                  </small>
                </div>
              </div>

              {storageReport && (storageReport.totalBytes + localChatBytes) > 0 && (
                <div className="s-storage-bar" role="img" aria-label="应用数据空间分布">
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
                          title={`${STORAGE_META[item.id].label}：${formatBytes(item.bytes)}`}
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
                  const meta = STORAGE_META[item.id];
                  const busy = storageCleaning === item.id || storageCleaning === 'all';
                  return (
                    <div key={item.id} className="s-setting-row s-storage-row">
                      <div className="s-storage-row-info">
                        <i className="s-storage-dot" style={{ background: item.color }} aria-hidden="true" />
                        <div className="s-setting-row-text">
                          <strong>
                            {meta.label}
                            {item.files > 0 && <span className="s-storage-count">{item.files} 项</span>}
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
                            {busy ? '清理中' : '清理'}
                          </button>
                        ) : (
                          <span className="s-tag">核心数据</span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>

            <section className="s-card s-settings-section">
              <div className="s-settings-head">
                <h2 className="s-section-title"><UiIcon name="transfer" />{t.settings.migrationTitle}</h2>
                <p>{t.settings.migrationDesc}</p>
              </div>
              <div className="s-settings-buttons">
                <button type="button" onClick={onExportSettings}>{t.settings.exportSettings}</button>
                <button type="button" onClick={onImportSettings}>{t.settings.importSettings}</button>
                <button type="button" onClick={onExportWorkspace}>{t.settings.exportWorkspace}</button>
                <button type="button" onClick={onImportWorkspace}>{t.settings.importWorkspace}</button>
              </div>
            </section>

            <section className="s-card s-settings-section">
              <div className="s-settings-head">
                <h2 className="s-section-title"><UiIcon name="wrench" />{t.settings.maintenanceTitle}</h2>
                <p>{t.settings.maintenanceDesc}</p>
              </div>
              <div className="s-settings-buttons">
                <button type="button" onClick={onRestoreBackup}>{t.settings.restoreBackup}</button>
                <button type="button" className="danger" onClick={onResetSettings}>{t.settings.resetSettings}</button>
              </div>
            </section>
          </>
        )}

        {tab === 'about' && (
          <>
            <section className="s-card s-about-hero">
              <div className="s-about-brand">
                <div className="s-about-mark"><UiIcon name="logo" size={28} /></div>
                <div className="s-about-meta">
                  <div className="s-about-title-row">
                    <h2>LlamaDeck</h2>
                    <span className="s-tag accent">{versionText}</span>
                    {appInfo && <span className="s-tag">{appInfo.packaged ? 'Portable' : 'Dev'}</span>}
                  </div>
                  <p>{t.settings.aboutDesc}</p>
                </div>
              </div>
              <div className="s-about-actions">
                <button type="button" className="primary" disabled={updateChecking} onClick={() => void checkAppUpdate()}>
                  <UiIcon name="refresh" size={14} />
                  {updateChecking ? t.common.checking : t.settings.checkAppUpdate}
                </button>
                <button type="button" onClick={() => openExternal(appInfo?.releasesUrl || 'https://github.com/jhlxlml/llamadeck/releases')}>
                  <UiIcon name="external" size={14} />
                  {t.settings.openReleases}
                </button>
              </div>
            </section>

            {updateError && (
              <div className="s-card s-update-banner error" role="alert">
                <UiIcon name="alert" size={16} />
                <span>检查更新失败：{updateError}</span>
              </div>
            )}

            {updateInfo && (
              <section className={`s-card s-update-banner ${updateInfo.hasUpdate ? 'has-update' : 'up-to-date'}`} role="status">
                <div className="s-update-head">
                  <div className="s-update-title">
                    <UiIcon name={updateInfo.hasUpdate ? 'sparkles' : 'check'} size={16} />
                    <strong>
                      {updateInfo.hasUpdate
                        ? `${t.settings.updateAvailable}：${updateInfo.tag || `v${updateInfo.latestVersion}`}`
                        : updateInfo.noReleaseYet
                          ? `${t.settings.noReleaseYet}（当前 v${updateInfo.currentVersion}）`
                          : `${t.settings.upToDate}（v${updateInfo.currentVersion}）`}
                    </strong>
                    {updateInfo.publishedAt && <small>{new Date(updateInfo.publishedAt).toLocaleDateString()}</small>}
                  </div>
                  {updateInfo.hasUpdate && (
                    <div className="s-settings-buttons">
                      {updateInfo.assetUrl && (
                        <button type="button" className="primary" disabled={updateProgress !== null} onClick={() => void downloadAppUpdate()}>
                          <UiIcon name="download" size={14} />
                          {updateProgress !== null ? `下载中 ${updateProgress}%` : `下载更新包${updateInfo.assetSizeMB ? ` (${updateInfo.assetSizeMB} MB)` : ''}`}
                        </button>
                      )}
                      <button type="button" onClick={() => openExternal(updateInfo.url)}>
                        <UiIcon name="external" size={14} />
                        {t.settings.openReleases}
                      </button>
                    </div>
                  )}
                </div>
                {updateProgress !== null && (
                  <div className="s-progress-track">
                    <div className="s-progress-fill" style={{ width: `${updateProgress}%` }} />
                  </div>
                )}
                {updateInfo.hasUpdate && updateInfo.notes && (
                  <pre className="s-update-notes">{updateInfo.notes}</pre>
                )}
              </section>
            )}

            <section className="s-card s-settings-section">
              <div className="s-section-heading">
                <h2 className="s-section-title"><UiIcon name="cpu" />{t.settings.runtimeInfo}</h2>
                <button type="button" onClick={() => void window.llama?.openDataDir?.()}>
                  <UiIcon name="folder" size={14} />
                  {t.settings.openDataDir}
                </button>
              </div>
              <dl className="s-sys-dl">
                <dt>应用版本</dt>
                <dd>{versionText}</dd>
                <dt>Electron</dt>
                <dd>{appInfo?.electron || '—'}</dd>
                <dt>Chromium</dt>
                <dd>{appInfo?.chrome || '—'}</dd>
                <dt>Node.js</dt>
                <dd>{appInfo?.node || '—'}</dd>
                <dt>运行平台</dt>
                <dd>{appInfo?.platform || 'win32 x64'}</dd>
                <dt>便携数据目录</dt>
                <dd className="s-mono-ellipsis" title={appInfo?.dataRoot || ''}>{appInfo?.dataRoot || 'LlamaDeck-data'}</dd>
              </dl>
            </section>

            <section className="s-card s-settings-section">
              <div className="s-settings-buttons">
                <button type="button" onClick={() => openExternal(appInfo?.repoUrl || 'https://github.com/jhlxlml/llamadeck')}>
                  <UiIcon name="external" size={14} />
                  {t.settings.openRepo}
                </button>
                <button type="button" onClick={() => openExternal(appInfo?.releasesUrl || 'https://github.com/jhlxlml/llamadeck/releases')}>
                  <UiIcon name="sparkles" size={14} />
                  {t.settings.openReleases}
                </button>
                <button type="button" onClick={() => openExternal('https://github.com/jhlxlml/llamadeck/issues')}>
                  <UiIcon name="message" size={14} />
                  {t.settings.reportIssue}
                </button>
              </div>
            </section>
          </>
        )}
      </div>
    </div>
  );
}
