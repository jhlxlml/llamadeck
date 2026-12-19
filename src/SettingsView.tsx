import { useEffect, useState } from 'react';
import type { Diagnostic, Engine, Language, Preset, Settings, ThemeColor } from './types';
import UiIcon from './UiIcon';
import { useI18n } from './i18n-context';

const colors: { id: ThemeColor; label: string; color: string; soft: string }[] = [
  { id: 'violet', label: '紫罗兰', color: '#6366f1', soft: '#eef2ff' },
  { id: 'blue', label: '海湾蓝', color: '#2563eb', soft: '#eff6ff' },
  { id: 'teal', label: '青绿色', color: '#0d9488', soft: '#f0fdfa' },
  { id: 'rose', label: '玫瑰红', color: '#e11d48', soft: '#fff1f2' },
  { id: 'amber', label: '琥珀金', color: '#d97706', soft: '#fffbeb' },
];

type SettingsViewProps = { settings: Settings; engines: Engine[]; presets: Preset[]; theme: 'light' | 'dark'; themeColor: ThemeColor; onThemeToggle: () => void; onThemeColor: (color: ThemeColor) => void; onLanguageChange: (language: Language) => void; onToggleMinimizeToTray: (enabled: boolean) => void; onToggleAutoRestart: (enabled: boolean) => void; onToggleDesktopNotifications: (enabled: boolean) => void; onChangeGpuTempAlert: (tempC: number) => void; onChangeAutoStart: (presetId: string) => void; onAddEngine: () => void; onRegisterEngine?: (engine: Engine) => void; onRemoveEngine: (engine: Engine) => void; onAddModels: () => void; onRemoveModels: (directory: string) => void; onExportSettings: () => void; onImportSettings: () => void; onExportWorkspace: () => void; onImportWorkspace: () => void; onOpenReleasePage: () => void; onRestoreBackup: () => void; onResetSettings: () => void };

export default function SettingsView({ settings, engines, presets, theme, themeColor, onThemeToggle, onThemeColor, onLanguageChange, onToggleMinimizeToTray, onToggleAutoRestart, onToggleDesktopNotifications, onChangeGpuTempAlert, onChangeAutoStart, onAddEngine, onRegisterEngine, onRemoveEngine, onAddModels, onRemoveModels, onExportSettings, onImportSettings, onExportWorkspace, onImportWorkspace, onOpenReleasePage, onRestoreBackup, onResetSettings }: SettingsViewProps) {
  const { t } = useI18n();
  const [diagnostics, setDiagnostics] = useState<Diagnostic[]>([]);
  const [diagLoading, setDiagLoading] = useState(false);
  const [releaseInfo, setReleaseInfo] = useState<{ tag: string; url: string; publishedAt: string; assets?: { name: string; url: string; sizeMB: number }[] } | null>(null);
  const [releaseChecking, setReleaseChecking] = useState(false);
  const [downloadingAsset, setDownloadingAsset] = useState('');
  const [releaseError, setReleaseError] = useState('');
  const [loginAutoStart, setLoginAutoStart] = useState(false);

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

  useEffect(() => {
    window.llama?.getLoginAutoStart?.().then(setLoginAutoStart).catch(() => {});
  }, []);

  const toggleLoginAutoStart = async (enabled: boolean) => {
    if (typeof window.llama?.setLoginAutoStart !== 'function') return;
    const actual = await window.llama.setLoginAutoStart(enabled);
    setLoginAutoStart(actual);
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

  return <div className="s-settings">
    <section className="s-card s-theme-card">
      <div className="s-theme-heading"><div><h2 className="s-section-title"><UiIcon name="palette" />{t.settings.appearanceTitle}</h2><p>{t.settings.appearanceDesc}</p></div></div>
      <div className="s-theme-options">
        <button className={`s-theme-option s-theme-mode-option ${theme === 'dark' ? 'active' : ''}`} style={{ '--theme-accent': 'var(--accent)', '--theme-soft': 'var(--accent-soft)' } as React.CSSProperties} onClick={onThemeToggle} aria-pressed={theme === 'dark'} title={t.settings.darkMode}><UiIcon name={theme === 'light' ? 'moon' : 'sun'} size={15} /><b>{theme === 'light' ? t.settings.lightMode : t.settings.darkMode}</b>{theme === 'dark' && <UiIcon name="check" size={14} />}</button>
        {colors.map((item) => <button key={item.id} className={`s-theme-option ${themeColor === item.id ? 'active' : ''}`} style={{ '--theme-accent': item.color, '--theme-soft': item.soft } as React.CSSProperties} onClick={() => onThemeColor(item.id)} aria-pressed={themeColor === item.id}><span className="s-theme-swatch" /><b>{item.label}</b>{themeColor === item.id && <UiIcon name="check" size={14} />}</button>)}
      </div>
      <label className="s-tray-toggle">
        <input
          type="checkbox"
          checked={Boolean(settings.minimizeToTray)}
          onChange={(event) => onToggleMinimizeToTray(event.target.checked)}
        />
        <span>{t.settings.minimizeToTray}</span>
      </label>
      <label className="s-tray-toggle">
        <input
          type="checkbox"
          checked={loginAutoStart}
          onChange={(event) => void toggleLoginAutoStart(event.target.checked)}
        />
        <span>{t.settings.loginAutoStart}</span>
      </label>
      <label className="s-tray-toggle">
        <input
          type="checkbox"
          checked={Boolean(settings.autoRestartOnCrash)}
          onChange={(event) => onToggleAutoRestart(event.target.checked)}
        />
        <span>{t.settings.autoRestartOnCrash}</span>
      </label>
      <label className="s-tray-toggle">
        <input
          type="checkbox"
          checked={settings.desktopNotifications !== false}
          onChange={(event) => onToggleDesktopNotifications(event.target.checked)}
        />
        <span>{t.settings.desktopNotifications}</span>
      </label>
      <div className="s-autostart-row">
        <span>{t.settings.gpuTempAlert}</span>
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
      <div className="s-autostart-row">
        <span>{t.settings.autoStartPreset}</span>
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
      <div className="s-autostart-row">
        <span>{t.settings.languageLabel}</span>
        <select
          aria-label={t.settings.languageLabel}
          value={settings.language || 'zh-CN'}
          onChange={(event) => onLanguageChange(event.target.value as Language)}
        >
          <option value="zh-CN">简体中文</option>
          <option value="en">English</option>
        </select>
      </div>
    </section>
    <section className="s-card s-directory-card">
      <div className="s-section-heading">
        <h2 className="s-section-title"><UiIcon name="engine" />{t.settings.engineDirTitle}</h2>
        <div className="s-settings-buttons">
          <button type="button" className="s-inline-link" disabled={releaseChecking} onClick={() => void checkRelease()}>
            <UiIcon name="refresh" size={13} />
            {releaseChecking ? t.common.checking : t.settings.checkUpdate}
          </button>
          <button className="s-inline-link" onClick={onOpenReleasePage} title="llama.cpp GitHub Releases">
            {t.settings.releasePage}<UiIcon name="external" size={13} />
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
                  <button
                    type="button"
                    disabled={Boolean(downloadingAsset)}
                    onClick={() => void downloadAsset(asset)}
                  >
                    {downloadingAsset === asset.name ? '下载解压中…' : '下载并注册'}
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
      {releaseError && <small className="s-command-error">{releaseError}</small>}
      <button onClick={onAddEngine}><UiIcon name="folder-plus" size={16} />{t.settings.addEngine}</button>
      <div className="s-directory-list">{engines.map((engine) => <div className="s-row" key={engine.id}><span><b>{engine.name} · {(engine.kind || 'unknown').toUpperCase()}{!engine.valid && ' · Invalid'}</b><small title={engine.executablePath || engine.path}>{engine.executablePath || engine.path}</small><small title={engine.version || engine.message}>{engine.version || engine.message}</small></span><button onClick={() => onRemoveEngine(engine)}>{t.common.remove}</button></div>)}{!engines.length && <p className="s-directory-empty">{t.settings.noEngine}</p>}</div>
    </section>
    <section className="s-card s-directory-card">
      <div className="s-section-heading"><h2 className="s-section-title"><UiIcon name="folder" />{t.settings.modelDirTitle}</h2></div>
      <button onClick={onAddModels}><UiIcon name="folder-plus" size={16} />{t.settings.addModelDir}</button>
      <div className="s-directory-list">{settings.modelDirectories.map((directory) => <div className="s-row" key={directory}><span><b title={directory}>{directory.split(/[\\/]/).filter(Boolean).pop() || directory}</b><small title={directory}>{directory}</small></span><button onClick={() => onRemoveModels(directory)}>{t.common.remove}</button></div>)}{!settings.modelDirectories.length && <p className="s-directory-empty">{t.settings.noModelDir}</p>}</div>
    </section>
    <section className="s-card s-settings-actions"><h2 className="s-section-title"><UiIcon name="transfer" />{t.settings.migrationTitle}</h2><p>{t.settings.migrationDesc}</p><div className="s-settings-buttons"><button onClick={onExportSettings}>{t.settings.exportSettings}</button><button onClick={onImportSettings}>{t.settings.importSettings}</button><button onClick={onExportWorkspace}>{t.settings.exportWorkspace}</button><button onClick={onImportWorkspace}>{t.settings.importWorkspace}</button></div></section>
    <section className="s-card s-settings-actions s-settings-full">
      <h2 className="s-section-title"><UiIcon name="activity" />{t.settings.diagnosticsTitle}</h2>
      <p>{t.settings.diagnosticsDesc}</p>
      <div className="s-settings-buttons">
        <button type="button" disabled={diagLoading} onClick={() => void runDiagnostics()}>
          <UiIcon name="refresh" size={14} />
          {diagLoading ? t.common.checking : t.settings.runDiagnostics}
        </button>
        {diagnostics.length > 0 && (
          <button type="button" onClick={() => void exportDiagnostics()}>
            {t.settings.exportDiagnostics}
          </button>
        )}
      </div>
      {diagnostics.length > 0 && (
        <div className="s-diag-list">
          {diagnostics.map((item) => (
            <div key={item.name} className={`s-diag-item ${item.level}`}>
              <strong>{item.name}</strong>
              <span>{item.detail}</span>
              {item.advice && <small>{item.advice}</small>}
            </div>
          ))}
        </div>
      )}
    </section>
    <section className="s-card s-settings-actions">
      <h2 className="s-section-title"><UiIcon name="wrench" />{t.settings.maintenanceTitle}</h2>
      <p>{t.settings.maintenanceDesc}</p>
      <div className="s-settings-buttons">
        <button type="button" onClick={onRestoreBackup}><UiIcon name="refresh" size={14} />{t.settings.restoreBackup}</button>
        <button type="button" className="danger" onClick={onResetSettings}><UiIcon name="trash" size={14} />{t.settings.resetSettings}</button>
      </div>
    </section>
  </div>;
}
