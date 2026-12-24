import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import SettingsView from './SettingsView';
import type { Settings } from './types';

const settings: Settings = {
  language: 'zh-CN',
  modelDirectories: ['D:/Models'],
  engines: [],
  favorites: [],
  minimizeToTray: true,
  autoRestartOnCrash: false,
  desktopNotifications: true,
  gpuTempAlertC: 85,
};

const noop = () => {};

const renderSettings = (initialTab: 'general' | 'paths' | 'diagnostics' | 'data' | 'about' = 'general') =>
  renderToStaticMarkup(
    <SettingsView
      settings={settings}
      engines={[]}
      presets={[]}
      theme="light"
      themeColor="violet"
      initialTab={initialTab}
      onThemeToggle={noop}
      onThemeColor={noop}
      onLanguageChange={noop}
      onToggleMinimizeToTray={noop}
      onToggleAutoRestart={noop}
      onToggleDesktopNotifications={noop}
      onChangeGpuTempAlert={noop}
      onChangeAutoStart={noop}
      onAddEngine={noop}
      onRemoveEngine={noop}
      onAddModels={noop}
      onRemoveModels={noop}
      onExportSettings={noop}
      onImportSettings={noop}
      onExportWorkspace={noop}
      onImportWorkspace={noop}
      onOpenReleasePage={noop}
      onRestoreBackup={noop}
      onResetSettings={noop}
    />,
  );

describe('SettingsView Studio layout & About panel', () => {
  it('renders 5-category left navigation and general appearance/behavior switches', () => {
    const html = renderSettings('general');
    expect(html).toContain('s-settings-shell');
    expect(html).toContain('常规与外观');
    expect(html).toContain('引擎与模型');
    expect(html).toContain('环境诊断');
    expect(html).toContain('数据与备份');
    expect(html).toContain('关于与更新');
    expect(html).toContain('GPU 高温通知阈值');
  });

  it('renders About & App Updates panel with version badge, update checker, and runtime info', () => {
    const html = renderSettings('about');
    expect(html).toContain('LlamaDeck');
    expect(html).toContain('检查应用更新');
    expect(html).toContain('前往 Releases 下载');
    expect(html).toContain('GitHub 仓库');
    expect(html).toContain('打开便携数据目录');
    expect(html).toContain('运行时与环境');
  });

  it('renders Data & Backup panel with storage usage viewer and cleanup actions', () => {
    const html = renderSettings('data');
    expect(html).toContain('空间占用与清理');
    expect(html).toContain('一键清理可清理项');
    expect(html).toContain('界面与渲染缓存');
    expect(html).toContain('运行日志');
    expect(html).toContain('未完成模型下载缓存');
    expect(html).toContain('测试台本地对话记录');
  });
});
