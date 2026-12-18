import { useState } from 'react';
import type { Diagnostic, Engine, Settings, ThemeColor } from './types';
import UiIcon from './UiIcon';

const colors: { id: ThemeColor; label: string; color: string; soft: string }[] = [
  { id: 'violet', label: '紫罗兰', color: '#6658d9', soft: '#eeecff' },
  { id: 'blue', label: '海湾蓝', color: '#3478c7', soft: '#eaf3ff' },
  { id: 'teal', label: '青绿色', color: '#168e84', soft: '#e7f7f4' },
  { id: 'rose', label: '玫瑰红', color: '#c15172', soft: '#fff0f4' },
  { id: 'amber', label: '琥珀金', color: '#b97817', soft: '#fff5df' },
];

type SettingsViewProps = { settings: Settings; engines: Engine[]; theme: 'light' | 'dark'; themeColor: ThemeColor; onThemeToggle: () => void; onThemeColor: (color: ThemeColor) => void; onToggleMinimizeToTray: (enabled: boolean) => void; onAddEngine: () => void; onRemoveEngine: (engine: Engine) => void; onAddModels: () => void; onRemoveModels: (directory: string) => void; onExportSettings: () => void; onImportSettings: () => void; onExportWorkspace: () => void; onImportWorkspace: () => void; onOpenReleasePage: () => void };

export default function SettingsView({ settings, engines, theme, themeColor, onThemeToggle, onThemeColor, onToggleMinimizeToTray, onAddEngine, onRemoveEngine, onAddModels, onRemoveModels, onExportSettings, onImportSettings, onExportWorkspace, onImportWorkspace, onOpenReleasePage }: SettingsViewProps) {
  const [diagnostics, setDiagnostics] = useState<Diagnostic[]>([]);
  const [diagLoading, setDiagLoading] = useState(false);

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
        <button className={`s-theme-option s-theme-mode-option ${theme === 'dark' ? 'active' : ''}`} style={{ '--theme-accent': 'var(--accent)', '--theme-soft': 'var(--accent-soft)' } as React.CSSProperties} onClick={onThemeToggle} aria-pressed={theme === 'dark'} title="切换浅色/深色模式"><span className="s-theme-mode-icon"><UiIcon name={theme === 'light' ? 'moon' : 'sun'} size={17} /></span><b>{theme === 'light' ? '浅色模式' : '深色模式'}</b>{theme === 'dark' && <i>✓</i>}</button>
        {colors.map((item) => <button key={item.id} className={`s-theme-option ${themeColor === item.id ? 'active' : ''}`} style={{ '--theme-accent': item.color, '--theme-soft': item.soft } as React.CSSProperties} onClick={() => onThemeColor(item.id)} aria-pressed={themeColor === item.id}><span className="s-theme-swatch" /><b>{item.label}</b>{themeColor === item.id && <i>✓</i>}</button>)}
      </div>
      <label className="s-tray-toggle">
        <input
          type="checkbox"
          checked={Boolean(settings.minimizeToTray)}
          onChange={(event) => onToggleMinimizeToTray(event.target.checked)}
        />
        <span>关闭主窗口时最小化到系统托盘（保持本地 API 服务在后台运行，从托盘右键菜单彻底退出）</span>
      </label>
    </section>
    <section className="s-card s-directory-card">
      <div className="s-section-heading"><h2 className="s-section-title"><UiIcon name="engine" />引擎目录</h2><button className="s-inline-link" onClick={onOpenReleasePage} title="打开 llama.cpp GitHub Releases">官方发布页<UiIcon name="external" size={13} /></button></div>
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
      <h2 className="s-section-title"><UiIcon name="info" />环境自检</h2>
      <p>检测便携数据目录写入权限、NVIDIA GPU 驱动与默认端口状态。</p>
      <div className="s-settings-buttons">
        <button type="button" disabled={diagLoading} onClick={() => void runDiagnostics()}>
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
  </div>;
}
