import { useEffect, useState } from 'react';
import type { AppInfo, AppUpdateInfo, Diagnostic, Engine, Language, Preset, Settings, ThemeColor } from './types';
import UiIcon, { type UiIconName } from './UiIcon';
import { useI18n } from './i18n-context';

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
  const [releaseError, setReleaseError] = useState('');
  const [loginAutoStart, setLoginAutoStart] = useState(false);
  const [appInfo, setAppInfo] = useState<AppInfo | null>(null);
  const [updateInfo, setUpdateInfo] = useState<AppUpdateInfo | null>(null);
  const [updateChecking, setUpdateChecking] = useState(false);
  const [updateError, setUpdateError] = useState('');
  const [updateProgress, setUpdateProgress] = useState<number | null>(null);

  useEffect(() => {
    if (typeof window.llama?.onAppUpdateProgress !== 'function') return;
    return window.llama.onAppUpdateProgress((p) => setUpdateProgress(p.percent));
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
    setReleaseError('');
    try {
      const engine = await window.llama.downloadEngineRelease(asset);
      if (engine && onRegisterEngine) onRegisterEngine(engine);
    } catch (error) {
      setReleaseError(String(error));
    } finally {
      setDownloadingAsset('');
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
              {releaseInfo && (
                <div className="s-release-box" role="status">
                  <div className="s-release-banner">
                    <span>Latest: <strong>{releaseInfo.tag}</strong>{releaseInfo.publishedAt ? ` · ${new Date(releaseInfo.publishedAt).toLocaleDateString()}` : ''}</span>
                    <button type="button" onClick={onOpenReleasePage}>{t.settings.releasePage}</button>
                  </div>
                  {Boolean(releaseInfo.assets?.length) && (
                    <div className="s-release-assets">
                      {releaseInfo.assets!.map((asset) => (
                        <div key={asset.name} className="s-release-asset-row">
                          <span title={asset.name}>{asset.name}</span>
                          <small>{asset.sizeMB} MB</small>
                          <button type="button" disabled={Boolean(downloadingAsset)} onClick={() => void downloadAsset(asset)}>
                            {downloadingAsset === asset.name ? '下载解压中…' : '下载并注册'}
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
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
