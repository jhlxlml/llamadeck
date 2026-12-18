import { useState } from 'react';
import type { Diagnostic, Engine, Preset, Settings, ThemeColor } from './types';
import UiIcon from './UiIcon';

const colors: { id: ThemeColor; label: string; color: string; soft: string }[] = [
  { id: 'violet', label: '紫罗兰', color: '#6366f1', soft: '#eef2ff' },
  { id: 'blue', label: '海湾蓝', color: '#2563eb', soft: '#eff6ff' },
  { id: 'teal', label: '青绿色', color: '#0d9488', soft: '#f0fdfa' },
  { id: 'rose', label: '玫瑰红', color: '#e11d48', soft: '#fff1f2' },
  { id: 'amber', label: '琥珀金', color: '#d97706', soft: '#fffbeb' },
];

type SettingsViewProps = { settings: Settings; engines: Engine[]; presets: Preset[]; theme: 'light' | 'dark'; themeColor: ThemeColor; onThemeToggle: () => void; onThemeColor: (color: ThemeColor) => void; onToggleMinimizeToTray: (enabled: boolean) => void; onChangeAutoStart: (presetId: string) => void; onAddEngine: () => void; onRemoveEngine: (engine: Engine) => void; onAddModels: () => void; onRemoveModels: (directory: string) => void; onExportSettings: () => void; onImportSettings: () => void; onExportWorkspace: () => void; onImportWorkspace: () => void; onOpenReleasePage: () => void; onRestoreBackup: () => void; onResetSettings: () => void };

export default function SettingsView({ settings, engines, presets, theme, themeColor, onThemeToggle, onThemeColor, onToggleMinimizeToTray, onChangeAutoStart, onAddEngine, onRemoveEngine, onAddModels, onRemoveModels, onExportSettings, onImportSettings, onExportWorkspace, onImportWorkspace, onOpenReleasePage, onRestoreBackup, onResetSettings }: SettingsViewProps) {
  const [diagnostics, setDiagnostics] = useState<Diagnostic[]>([]);
  const [diagLoading, setDiagLoading] = useState(false);
  const [releaseInfo, setReleaseInfo] = useState<{ tag: string; url: string; publishedAt: string } | null>(null);
  const [releaseChecking, setReleaseChecking] = useState(false);
  const [releaseError, setReleaseError] = useState('');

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
      <div className="s-theme-heading"><div><h2 className="s-section-title"><UiIcon name="palette" />主题颜色</h2><p>选择界面强调色，浅色和深色模式都会同步适配。</p></div></div>
      <div className="s-theme-options">
        <button className={`s-theme-option s-theme-mode-option ${theme === 'dark' ? 'active' : ''}`} style={{ '--theme-accent': 'var(--accent)', '--theme-soft': 'var(--accent-soft)' } as React.CSSProperties} onClick={onThemeToggle} aria-pressed={theme === 'dark'} title="切换浅色/深色模式"><UiIcon name={theme === 'light' ? 'moon' : 'sun'} size={15} /><b>{theme === 'light' ? '浅色模式' : '深色模式'}</b>{theme === 'dark' && <UiIcon name="check" size={14} />}</button>
        {colors.map((item) => <button key={item.id} className={`s-theme-option ${themeColor === item.id ? 'active' : ''}`} style={{ '--theme-accent': item.color, '--theme-soft': item.soft } as React.CSSProperties} onClick={() => onThemeColor(item.id)} aria-pressed={themeColor === item.id}><span className="s-theme-swatch" /><b>{item.label}</b>{themeColor === item.id && <UiIcon name="check" size={14} />}</button>)}
      </div>
      <label className="s-tray-toggle">
        <input
          type="checkbox"
          checked={Boolean(settings.minimizeToTray)}
          onChange={(event) => onToggleMinimizeToTray(event.target.checked)}
        />
        <span>关闭主窗口时最小化到系统托盘（保持本地 API 服务在后台运行，从托盘右键菜单彻底退出）</span>
      </label>
      <div className="s-autostart-row">
        <span>启动应用时自动拉起预设</span>
        <select
          aria-label="启动应用时自动拉起预设"
          value={settings.autoStartPresetId || ''}
          onChange={(event) => onChangeAutoStart(event.target.value)}
        >
          <option value="">关闭（手动启动）</option>
          {presets.map((item) => (
            <option key={item.id} value={item.id}>{item.name}</option>
          ))}
        </select>
      </div>
    </section>
    <section className="s-card s-directory-card">
      <div className="s-section-heading">
        <h2 className="s-section-title"><UiIcon name="engine" />引擎目录</h2>
        <div className="s-settings-buttons">
          <button type="button" className="s-inline-link" disabled={releaseChecking} onClick={() => void checkRelease()}>
            <UiIcon name="refresh" size={13} />
            {releaseChecking ? '检查中…' : '检查新版本'}
          </button>
          <button className="s-inline-link" onClick={onOpenReleasePage} title="打开 llama.cpp GitHub Releases">
            官方发布页<UiIcon name="external" size={13} />
          </button>
        </div>
      </div>
      {releaseInfo && (
        <div className="s-release-banner" role="status">
          <span>官方最新构建：<strong>{releaseInfo.tag}</strong>{releaseInfo.publishedAt ? ` · ${new Date(releaseInfo.publishedAt).toLocaleDateString()}` : ''}</span>
          <button type="button" onClick={onOpenReleasePage}>前往下载</button>
        </div>
      )}
      {releaseError && <small className="s-command-error">{releaseError}</small>}
      <button onClick={onAddEngine}><UiIcon name="folder-plus" size={16} />添加 llama.cpp 目录</button>
      <div className="s-directory-list">{engines.map((engine) => <div className="s-row" key={engine.id}><span><b>{engine.name} · {(engine.kind || 'unknown').toUpperCase()}{!engine.valid && ' · 无效'}</b><small title={engine.executablePath || engine.path}>{engine.executablePath || engine.path}</small><small title={engine.version || engine.message}>{engine.version || engine.message}</small></span><button onClick={() => onRemoveEngine(engine)}>移除</button></div>)}{!engines.length && <p className="s-directory-empty">尚未添加引擎，选择包含 llama-server.exe 的目录。</p>}</div>
    </section>
    <section className="s-card s-directory-card">
      <div className="s-section-heading"><h2 className="s-section-title"><UiIcon name="folder" />模型目录</h2></div>
      <button onClick={onAddModels}><UiIcon name="folder-plus" size={16} />添加模型目录</button>
      <div className="s-directory-list">{settings.modelDirectories.map((directory) => <div className="s-row" key={directory}><span><b title={directory}>{directory.split(/[\\/]/).filter(Boolean).pop() || directory}</b><small title={directory}>{directory}</small></span><button onClick={() => onRemoveModels(directory)}>移除</button></div>)}{!settings.modelDirectories.length && <p className="s-directory-empty">尚未添加模型目录，源文件保持原位，不会复制。</p>}</div>
    </section>
    <section className="s-card s-settings-actions"><h2 className="s-section-title"><UiIcon name="transfer" />配置迁移</h2><p>导出设置只包含目录和外观；导出工作区会同时包含全部预设。</p><div className="s-settings-buttons"><button onClick={onExportSettings}>导出设置</button><button onClick={onImportSettings}>导入设置</button><button onClick={onExportWorkspace}>导出工作区</button><button onClick={onImportWorkspace}>导入工作区</button></div></section>
    <section className="s-card s-settings-actions">
      <h2 className="s-section-title"><UiIcon name="activity" />环境自检</h2>
      <p>检测便携数据目录写入权限、NVIDIA GPU 驱动与默认端口状态。</p>
      <div className="s-settings-buttons">
        <button type="button" disabled={diagLoading} onClick={() => void runDiagnostics()}>
          <UiIcon name="refresh" size={14} />
          {diagLoading ? '检测中…' : '运行环境自检'}
        </button>
        {diagnostics.length > 0 && (
          <button type="button" onClick={() => void exportDiagnostics()}>
            导出诊断报告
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
      <h2 className="s-section-title"><UiIcon name="wrench" />配置维护</h2>
      <p>每次保存配置都会自动生成 settings.json.backup，损坏时可一键回滚。</p>
      <div className="s-settings-buttons">
        <button type="button" onClick={onRestoreBackup}><UiIcon name="refresh" size={14} />恢复最近备份</button>
        <button type="button" className="danger" onClick={onResetSettings}><UiIcon name="trash" size={14} />恢复默认设置</button>
      </div>
    </section>
  </div>;
}
