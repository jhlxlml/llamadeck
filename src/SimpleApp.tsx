import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import LaunchView, { PreflightSummary } from './LaunchView';
import ModelsView from './ModelsView';
import ServerView from './ServerView';
import SettingsView from './SettingsView';
import PlaygroundView from './PlaygroundView';
import { normalizeOfficialArgs } from './command-model';
import { diagnoseFailure } from './startup-diagnostics';
import type { Asset, Engine, Model, Preset, PreflightCheck, ServerState, Settings, ThemeColor } from './types';
import UiIcon from './UiIcon';
import { runtimeLogs } from './runtime-log-store';
import { commandDrafts } from './command-drafts';
import { serviceStatus } from './runtime-status';
import { officialViews } from './official-view-state';
import ConfirmDialog from './ConfirmDialog';
import { confirmDialog } from './confirm-dialog';
import ToastContainer from './ToastContainer';
import { toastStore } from './toast-store';

const emptyPreset: Preset = { id: 'default', name: '默认配置', engineId: '', modelPath: '', loraPaths: [], host: '127.0.0.1', port: 8080, apiKey: '', contextSize: 4096, gpuLayers: -1, parallel: 1, temperature: .8, extraArgs: '', officialArgs: { '--parallel': { enabled: false, value: '1' }, '--temp': { enabled: false, value: '0.8' } } };
type Page = 'launch' | 'models' | 'server' | 'chat' | 'settings';
const navItems: [Page, string, 'rocket' | 'cube' | 'terminal' | 'message' | 'settings'][] = [
  ['launch', '启动', 'rocket'],
  ['models', '模型', 'cube'],
  ['server', '控制台', 'terminal'],
  ['chat', '测试台', 'message'],
  ['settings', '设置', 'settings'],
];

function normalizePreset(value: Preset): Preset {
  const next = { ...emptyPreset, ...value, loraPaths: Array.isArray(value.loraPaths) ? value.loraPaths : [], officialArgs: normalizeOfficialArgs(value.officialArgs || {}) };
  for (const [flag, field] of [['--ctx-size', 'contextSize'], ['--gpu-layers', 'gpuLayers'], ['--parallel', 'parallel'], ['--temp', 'temperature']] as const) if (next.officialArgs[flag]) next.officialArgs[flag].value = String(next[field]);
  return next;
}

export default function SimpleApp() {
  const [page, setPage] = useState<Page>('launch');
  const [settings, setSettings] = useState<Settings>({ language: 'zh-CN', modelDirectories: [], engines: [], favorites: [] });
  const [models, setModels] = useState<Model[]>([]);
  const [modelsLoading, setModelsLoading] = useState(false);
  const [assets, setAssets] = useState<Asset[]>([]);
  const [preset, setPreset] = useState<Preset>(emptyPreset);
  const commandPending = useSyncExternalStore(commandDrafts.subscribe, () => commandDrafts.pending(preset.id));
  const anyCommandPending = useSyncExternalStore(commandDrafts.subscribe, commandDrafts.hasPending);
  const [presets, setPresets] = useState<Preset[]>([]);
  const [state, setState] = useState<ServerState>({ status: 'stopped' });

  const setNotice = (message: string) => {
    if (message) toastStore.push(message);
    else toastStore.clear();
  };
  const [query, setQuery] = useState('');
  const [preflight, setPreflight] = useState<PreflightCheck[]>([]);
  const [preflightLoading, setPreflightLoading] = useState(false);
  const [theme, setTheme] = useState<'light' | 'dark'>(() => localStorage.getItem('llamadesk-theme') === 'dark' ? 'dark' : 'light');
  const [themeColor, setThemeColor] = useState<ThemeColor>(() => (localStorage.getItem('llamadesk-theme-color') as ThemeColor) || 'violet');
  const scanToken = useRef(0);
  const contentRef = useRef<HTMLElement>(null);
  const startLock = useRef(false);
  const engines = settings.engines || [];
  const running = state.status === 'ready' || state.status === 'starting' || Boolean(state.pid);
  const { className: statusClass, label: statusLabel } = serviceStatus(state);
  const primaryModels = useMemo(() => models.filter((model) => (model.kind || 'model') === 'model'), [models]);
  const draftModels = useMemo(() => models.filter((model) => model.kind === 'draft'), [models]);
  const localEndpoint = (state.endpoint || `http://${preset.host}:${preset.port}`).replace('0.0.0.0', '127.0.0.1').replace(/\/$/, '');
  const apiEndpoint = `${localEndpoint}/v1`;
  const preflightKey = useMemo(() => {
    const { name: _ignoredName, ...launchFields } = preset;
    return JSON.stringify(launchFields);
  }, [preset]);

  useEffect(() => { contentRef.current?.scrollTo({ top: 0, left: 0 }); }, [page]);

  useEffect(() => {
    let active = true;
    if (state.status === 'ready' || state.status === 'starting') {
      setPreflightLoading(false);
      return () => { active = false; };
    }
    setPreflightLoading(true);
    const timer = window.setTimeout(async () => {
      try {
        const engine = engines.find((item) => item.id === preset.engineId);
        const checks = await window.llama.validateServer({ preset, engine });
        if (active) setPreflight(checks);
      } catch {
        if (active) setPreflight([{ name: '启动检查', ok: false, detail: '检查服务状态失败', advice: '确认应用仍在正常运行后重试。' }]);
      } finally { if (active) setPreflightLoading(false); }
    }, 400);
    return () => { active = false; window.clearTimeout(timer); };
  }, [preflightKey, engines, state.status]);

  const saveSettings = async (next: Settings) => { await window.llama.saveSettings(next); setSettings(next); };
  const scan = async (directories = settings.modelDirectories, favorites = settings.favorites, recentModels = settings.recentModels || []) => {
    const token = ++scanToken.current;
    setModelsLoading(true);
    try {
      let nextModels: Model[];
      let nextAssets: Asset[];
      let warnings: string[] = [];
      if (typeof window.llama.scanLibrary === 'function') {
        const result = await window.llama.scanLibrary({ directories, favorites, recentModels });
        nextModels = result.models;
        nextAssets = result.assets;
        warnings = result.warnings || [];
      } else {
        [nextModels, nextAssets] = await Promise.all([
          window.llama.scanModels({ directories, favorites, recentModels }),
          window.llama.scanAssets(directories),
        ]);
      }
      if (token !== scanToken.current) return;
      setModels(nextModels);
      setAssets(nextAssets);
      if (warnings.length) {
        setNotice(`扫描完成，但有 ${warnings.length} 处目录/文件无法读取：${warnings[0]}`);
      }
    } catch (error) {
      if (token === scanToken.current) setNotice(`扫描失败：${String(error)}`);
    } finally {
      if (token === scanToken.current) setModelsLoading(false);
    }
  };
  const clearModelScan = () => { scanToken.current++; setModelsLoading(false); setModels([]); setAssets([]); };

  useEffect(() => {
    let active = true;
    const failure = (error: unknown) => { if (active) setNotice(String(error)); };
    Promise.all([window.llama.loadSettings(), window.llama.listPresets(), window.llama.serverState()])
      .then(async ([loadedSettings, loadedPresets, currentState]) => {
        if (!active) return;
        setSettings(loadedSettings);
        if (loadedSettings.themeColor) setThemeColor(loadedSettings.themeColor);
        const normalizedPresets = loadedPresets.map(normalizePreset);
        setPresets(normalizedPresets);
        if (normalizedPresets[0]) setPreset(normalizedPresets[0]);
        setState(currentState);
        if (loadedSettings.modelDirectories.length) {
          await scan(loadedSettings.modelDirectories, loadedSettings.favorites, loadedSettings.recentModels || []);
        }
        if (active && loadedSettings.autoStartPresetId && currentState.status === 'stopped') {
          const target = normalizedPresets.find((item) => item.id === loadedSettings.autoStartPresetId);
          const targetEngine = target ? loadedSettings.engines.find((e) => e.id === target.engineId) : undefined;
          if (target && targetEngine) {
            setPreset(target);
            setNotice(`正在自动启动预设：${target.name}`);
            try {
              const nextState = await window.llama.startServer({ engine: targetEngine, preset: target });
              if (active) setState(nextState);
            } catch (error) {
              failure(error);
            }
          }
        }
      })
      .catch(failure);
    const unsubscribeState = window.llama.onState((next) => { if (active) setState(next.status === 'failed' ? { ...next, diagnostic: next.diagnostic || diagnoseFailure(next.message || '服务启动失败') } : next); });
    const unsubscribeLog = window.llama.onLog(runtimeLogs.append);
    const unhandled = (event: PromiseRejectionEvent) => { event.preventDefault(); failure(event.reason); };
    window.addEventListener('unhandledrejection', unhandled);
    return () => { active = false; scanToken.current++; if (typeof unsubscribeState === 'function') unsubscribeState(); if (typeof unsubscribeLog === 'function') unsubscribeLog(); window.removeEventListener('unhandledrejection', unhandled); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const addEngine = async () => { const directory = await window.llama.pickFolder(); if (!directory) return; const engine = await window.llama.importEngine(directory); if (!engine.valid) { setNotice(engine.message); return; } await saveSettings({ ...settings, engines: [...engines.filter((item) => item.path !== engine.path), engine] }); setPreset((current) => ({ ...current, engineId: engine.id })); };
  const removeEngine = async (engine: Engine) => { await saveSettings({ ...settings, engines: engines.filter((item) => item.id !== engine.id) }); if (preset.engineId === engine.id) setPreset((current) => ({ ...current, engineId: '' })); };
  const clearEngine = () => { if (!preset.engineId) return; setPreset((current) => ({ ...current, engineId: '' })); setNotice('已取消当前引擎选择。引擎记录仍保留在设置中。'); };
  const addModels = async () => { const directory = await window.llama.pickFolder(); if (!directory) return; const directories = settings.modelDirectories.includes(directory) ? settings.modelDirectories : [...settings.modelDirectories, directory]; await saveSettings({ ...settings, modelDirectories: directories }); await scan(directories); };
  const pathInDirectory = (file: string | undefined, directory: string) => { if (!file) return false; const normalizedFile = file.replace(/[\\/]+/g, '/').replace(/\/$/, '').toLowerCase(); const normalizedDirectory = directory.replace(/[\\/]+/g, '/').replace(/\/$/, '').toLowerCase(); return normalizedFile === normalizedDirectory || normalizedFile.startsWith(`${normalizedDirectory}/`); };
  const removeModels = async (directory: string) => {
    const directories = settings.modelDirectories.filter((item) => item !== directory);
    const retained = (file: string | undefined) => Boolean(file && directories.some(item => pathInDirectory(file, item)));
    await saveSettings({ ...settings, modelDirectories: directories });
    // Invalidate old scans and selections before waiting for filesystem work.
    clearModelScan();
    setPreset(current => ({ ...current, modelPath: retained(current.modelPath) ? current.modelPath : '', draftModelPath: retained(current.draftModelPath) ? current.draftModelPath : undefined, mmprojPath: retained(current.mmprojPath) ? current.mmprojPath : undefined, loraPaths: (current.loraPaths || []).filter(retained) }));
    setNotice('已移除模型目录；不再属于已添加目录的模型选择已清除，源文件未删除。');
    if (directories.length) await scan(directories);
  };
  const start = async () => {
    if (commandDrafts.pending(preset.id)) { setNotice('参数汇总有未应用修改，请先点击“识别并应用”。'); return; }
    if (startLock.current) return;
    startLock.current = true;
    try {
      const engine = engines.find(item => item.id === preset.engineId);
      setNotice('');
      const next = await window.llama.startServer({ engine, preset: normalizePreset(preset) });
      setState(next); if (next.status === 'failed') setNotice(next.message || '启动失败');
    } catch (error) { const message = String(error); setNotice(message); }
    finally { startLock.current = false; }
  };
  const stop = async () => { try { await window.llama.stopServer(); return true; } catch (error) { setNotice(String(error)); return false; } };
  const restart = async () => { if (running && !(await stop())) return; await start(); };
  const openWebUI = async () => { try { await window.llama.openWebUI(); } catch (error) { setNotice(`无法打开 WebUI：${String(error)}`); } };
  const openReleasePage = async () => { const url = 'https://github.com/ggml-org/llama.cpp/releases'; try { if (typeof window.llama.openReleasePage === 'function') { await window.llama.openReleasePage(); return; } window.open(url, '_blank', 'noopener,noreferrer'); } catch (error) { setNotice(`无法打开官方发布页：${String(error)}`); } };
  const openLogs = async () => { const error = await window.llama.openLogs(); if (error) setNotice(error); };
  const clearDiskLogs = async () => {
    if (!(await confirmDialog({ title: '清理磁盘日志', message: '确定清理磁盘中的运行日志吗？当前服务日志也会停止写入旧文件。', confirmLabel: '清理日志', danger: true }))) return;
    await window.llama.clearLogs();
    runtimeLogs.clear();
    setNotice('磁盘日志已清理。');
  };
  const copyText = async (text: string, label: string) => { try { await navigator.clipboard.writeText(text); setNotice(`${label}已复制。`); } catch { setNotice('复制失败，请检查系统剪贴板权限。'); } };

  const savePreset = async () => {
    if (commandDrafts.pending(preset.id)) {
      setNotice('参数汇总有未应用修改，请先点击“识别并应用”后再保存。');
      return;
    }
    const modelName = models.find((item) => item.path === preset.modelPath)?.name.replace(/\.gguf$/i, '');
    const trimmedName = preset.name.trim();
    const isExisting = presets.some((item) => item.id === preset.id);
    const automatic = !isExisting && ['默认配置', '新配置', 'Default server'].includes(trimmedName);
    const next = {
      ...preset,
      officialArgs: normalizeOfficialArgs(preset.officialArgs),
      name: automatic && modelName ? modelName : trimmedName || modelName || '未命名配置',
    };
    await window.llama.savePreset(next);
    setPreset(next);
    setPresets((items) => (items.some((item) => item.id === next.id) ? items.map((item) => (item.id === next.id ? next : item)) : [...items, next]));
    setNotice(`已保存配置：${next.name}`);
  };
  const shortcutRef = useRef({ page, running, start, savePreset });
  shortcutRef.current = { page, running, start, savePreset };
  useEffect(() => {
    const onShortcut = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey)) return;
      const { page: currentPage, running: isRunning, start: runStart, savePreset: runSave } = shortcutRef.current;
      if (currentPage !== 'launch') return;
      const target = event.target as HTMLElement | null;
      const inEditable = Boolean(target && (target.tagName === 'TEXTAREA' || target.tagName === 'INPUT' || target.tagName === 'SELECT' || target.isContentEditable));
      if (event.key === 'Enter' && !inEditable) {
        event.preventDefault();
        if (!isRunning) void runStart();
      }
      if (event.key.toLowerCase() === 's') {
        event.preventDefault();
        void runSave();
      }
    };
    window.addEventListener('keydown', onShortcut);
    return () => window.removeEventListener('keydown', onShortcut);
  }, []);
  const createPreset = () => setPreset({ ...emptyPreset, id: crypto.randomUUID(), name: '新配置', engineId: preset.engineId });
  const duplicatePreset = async () => {
    if (commandDrafts.pending(preset.id)) {
      setNotice('参数汇总有未应用修改，请先点击“识别并应用”后再复制。');
      return;
    }
    const copy = normalizePreset({
      ...preset,
      id: crypto.randomUUID(),
      name: `${preset.name || '未命名配置'} (副本)`,
    });
    await window.llama.savePreset(copy);
    setPresets((items) => [...items, copy]);
    setPreset(copy);
    setNotice(`已复制配置：${copy.name}`);
  };
  const deletePreset = async (item: Preset) => {
    if (!(await confirmDialog({ title: '删除配置', message: `确定删除配置“${item.name}”吗？此操作无法撤销。`, confirmLabel: '删除', danger: true }))) return;
    const remaining = (await window.llama.deletePreset(item.id)).map(normalizePreset);
    commandDrafts.clear(item.id);
    officialViews.clear(item.id);
    setPresets(remaining);
    if (item.id === preset.id) setPreset(remaining[0] || { ...emptyPreset, id: crypto.randomUUID(), name: '新配置' });
  };
  const useModelAsset = async (model: Model) => { const kind = model.kind || 'model'; if (kind === 'mmproj') setPreset({ ...preset, mmprojPath: model.path }); else if (kind === 'draft') setPreset({ ...preset, draftModelPath: model.path, speculativeType: preset.speculativeType || 'draft-simple' }); else if (kind === 'lora') setPreset({ ...preset, loraPaths: [model.path] }); else setPreset({ ...preset, modelPath: model.path }); const recentModels = [model.path, ...(settings.recentModels || []).filter((path) => path !== model.path)].slice(0, 12); await saveSettings({ ...settings, recentModels }); setModels((items) => items.map((item) => item.path === model.path ? { ...item, lastUsed: Date.now() } : item)); setPage('launch'); };
  const toggleFavorite = async (model: Model) => {
    const isFav = settings.favorites.includes(model.path);
    const favorites = isFav ? settings.favorites.filter((path) => path !== model.path) : [...settings.favorites, model.path];
    await saveSettings({ ...settings, favorites });
    setModels((items) => items.map((item) => item.path === model.path ? { ...item, favorite: !isFav } : item));
  };
  const checkModel = async (model: Model) => window.llama.checkModel(model.path);

  const changeThemeColor = async (color: ThemeColor) => { setThemeColor(color); localStorage.setItem('llamadesk-theme-color', color); await saveSettings({ ...settings, themeColor: color }); };
  const toggleMinimizeToTray = async (minimizeToTray: boolean) => { await saveSettings({ ...settings, minimizeToTray }); setNotice(minimizeToTray ? '已开启关闭窗口时最小化到托盘。' : '已关闭最小化到托盘，关闭窗口将直接退出。'); };
  const changeAutoStart = async (autoStartPresetId: string) => { await saveSettings({ ...settings, autoStartPresetId }); setNotice(autoStartPresetId ? '已设置应用启动时自动拉起该预设。' : '已关闭启动时自动拉起服务。'); };
  const toggleTheme = () => { const next = theme === 'light' ? 'dark' : 'light'; setTheme(next); localStorage.setItem('llamadesk-theme', next); };
  const exportSettings = async () => { const ok = await window.llama.exportSettings(); if (ok) setNotice('设置已导出。'); };
  const importSettings = async () => { const imported = await window.llama.importSettings(); if (!imported) return; setSettings(imported); setThemeColor(imported.themeColor || 'violet'); if (imported.modelDirectories.length) await scan(imported.modelDirectories, imported.favorites, imported.recentModels || []); else clearModelScan(); setNotice('设置已导入，模型和引擎路径将按当前电脑实际情况重新验证。'); };
  const exportWorkspace = async () => { const ok = await window.llama.exportWorkspace(); if (ok) setNotice('工作区已导出（包含设置和全部预设）。'); };
  const importWorkspace = async () => { const bundle = await window.llama.importWorkspace(); if (!bundle) return; const nextPresets = bundle.presets.map(normalizePreset); setSettings(bundle.settings); setPresets(nextPresets); setPreset(nextPresets[0] || { ...emptyPreset, id: crypto.randomUUID(), name: '新配置' }); setThemeColor(bundle.settings.themeColor || 'violet'); if (bundle.settings.modelDirectories.length) await scan(bundle.settings.modelDirectories, bundle.settings.favorites, bundle.settings.recentModels || []); else clearModelScan(); setNotice(`工作区已导入，恢复 ${nextPresets.length} 个预设。`); };
  const presetDirty = !presets.some((item) => item.id === preset.id && JSON.stringify(normalizePreset(item)) === JSON.stringify(normalizePreset(preset)));
  const meaningfulChanges = presetDirty && Boolean(presets.some(item => item.id === preset.id) || preset.engineId || preset.modelPath || preset.extraArgs || Object.values(preset.officialArgs).some(item => item.enabled));
  useEffect(() => { if (typeof window.llama.setUnsavedChanges === 'function') window.llama.setUnsavedChanges(meaningfulChanges || anyCommandPending); }, [meaningfulChanges, anyCommandPending]);
  const selectPreset = async (item: Preset) => {
    if (item.id === preset.id) return;
    if ((meaningfulChanges || commandPending) && !(await confirmDialog({ title: '切换配置', message: '当前配置有未保存或未应用修改，确定切换吗？未应用的命令草稿会保留。', confirmLabel: '切换' }))) return;
    setPreset(normalizePreset(item));
  };
  const newPreset = async () => {
    if ((meaningfulChanges || commandPending) && !(await confirmDialog({ title: '新建配置', message: '当前配置有未保存或未应用修改，确定新建配置吗？未应用的命令草稿会保留。', confirmLabel: '新建' }))) return;
    createPreset();
  };
  const exportPreset = async () => {
    if (commandDrafts.pending(preset.id)) { setNotice('请先识别并应用参数汇总的修改，再导出配置。'); return; }
    if (preset.apiKey && !(await confirmDialog({ title: '导出含密钥的配置', message: '导出的配置包含 API Key，请妥善保管且不要公开分享。是否继续？', confirmLabel: '继续导出' }))) return;
    try { if (await window.llama.exportPreset(normalizePreset(preset))) setNotice('当前配置已导出。'); } catch (error) { setNotice(`导出失败：${String(error)}`); }
  };
  const importPreset = async () => {
    if ((meaningfulChanges || commandPending) && !(await confirmDialog({ title: '导入配置', message: '导入会切换到新配置，未保存的表单修改将被放弃；命令草稿会保留。是否继续？', confirmLabel: '继续导入' }))) return;
    try {
      const imported = await window.llama.importPreset(); if (!imported) return;
      const next = normalizePreset({ ...imported, id: crypto.randomUUID(), engineId: engines.some(item => item.id === imported.engineId) ? imported.engineId : '' });
      await window.llama.savePreset(next); setPresets(items => [...items, next]); setPreset(next);
      setNotice(`已导入为新配置：${next.name}。请确认本机引擎与模型路径。`);
    } catch (error) { setNotice(`导入失败：${String(error)}`); }
  };
  return <main className={`simple-app ${theme} theme-${themeColor}`}>
    <aside className="s-sidebar">
      <div className="s-logo">
        <div className="s-logo-mark"><UiIcon name="logo" size={18} /></div>
        <div className="s-brand">
          <strong>LLAMA<span>DECK</span></strong>
          <small>llama.cpp Studio</small>
        </div>
        <button className="s-theme-toggle" title={theme === 'light' ? '切换深色模式' : '切换浅色模式'} aria-label={theme === 'light' ? '切换深色模式' : '切换浅色模式'} onClick={toggleTheme}>
          <UiIcon name={theme === 'light' ? 'moon' : 'sun'} size={16} />
        </button>
      </div>
      <nav>
        {navItems.map(([id, label, icon]) => (
          <button key={id} className={page === id ? 'active' : ''} aria-current={page === id ? 'page' : undefined} aria-label={label} title={label} onClick={() => setPage(id)}>
            <UiIcon name={icon} size={17} />
            <span>{label}</span>
          </button>
        ))}
      </nav>
      <div className="s-sidebar-footer">
        <button className={`s-state ${statusClass}`} aria-label={`服务状态：${statusLabel}`} title={statusLabel} onClick={() => setPage('server')}>
          <i />
          <span>{statusLabel}</span>
          {running && <small className="s-state-port">:{state.preset?.port || preset.port}</small>}
        </button>
        {running && (
          <button type="button" className="s-sidebar-stop danger" disabled={state.phase === 'stopping'} title="停止服务" aria-label="停止服务" onClick={() => void stop()}>
            <UiIcon name="stop" size={14} />
          </button>
        )}
      </div>
    </aside>
    <section className="s-main" ref={contentRef}>
      <header className="s-header">
        <div>
          <h1>{page === 'launch' ? '启动服务' : page === 'models' ? '模型库' : page === 'server' ? '服务控制台' : page === 'chat' ? '对话测试台' : '设置'}</h1>
          <p>{page === 'launch' ? '选择模型与参数并启动本地 OpenAI 兼容 API' : page === 'models' ? '管理本地 GGUF 模型、分片与多模态资产' : page === 'server' ? '实时监控资源占用、推理速度与服务日志' : page === 'chat' ? '直连本机 API 进行流式对话与速度基准测试' : '管理外观主题、引擎与模型目录及环境诊断'}</p>
        </div>
        <div className="s-header-actions">
          <button className={`s-status-pill ${statusClass}`} onClick={() => setPage('server')} title="查看服务控制台"><i /><span>{statusLabel}</span></button>
          {state.status === 'ready' && <button className="s-webui" onClick={openWebUI}><UiIcon name="external" size={14} />打开 WebUI</button>}
          {page === 'launch' && (
            <>
              <PreflightSummary checks={preflight} loading={preflightLoading} />
              <button className={running ? 'danger' : 'primary'} disabled={state.phase === 'stopping'} onClick={running ? stop : start}>
                <UiIcon name={running ? 'stop' : 'play'} size={14} />
                {state.phase === 'stopping' ? '停止中…' : state.status === 'starting' ? '取消启动' : running ? '停止服务' : '启动服务'}
              </button>
            </>
          )}
        </div>
      </header>
      {page === 'launch' && <LaunchView preset={preset} presets={presets} dirty={presetDirty || commandPending} engines={engines} directories={settings.modelDirectories} primaryModels={primaryModels} draftModels={draftModels} assets={assets} state={state} onChange={setPreset} onSelectPreset={selectPreset} onNew={newPreset} onDuplicate={duplicatePreset} onDelete={deletePreset} onSave={savePreset} onClearEngine={clearEngine} onImport={importPreset} onExport={exportPreset} />}
      {page === 'models' && <ModelsView models={models} loading={modelsLoading} query={query} directories={settings.modelDirectories} onQuery={setQuery} onAddDirectory={addModels} onScan={() => scan()} onRemoveDirectory={removeModels} onUse={useModelAsset} onToggleFavorite={toggleFavorite} onCheck={checkModel} />}
      {page === 'server' && <ServerView state={state} preset={state.preset || preset} models={models} apiEndpoint={apiEndpoint} onStart={start} onStop={stop} onRestart={restart} onOpenWebUI={openWebUI} onCopy={copyText} onClearLogs={runtimeLogs.clear} onOpenLogs={openLogs} onClearDiskLogs={clearDiskLogs} />}
      {page === 'chat' && <PlaygroundView state={state} preset={state.preset || preset} models={models} onGoLaunch={() => setPage('launch')} onStart={start} />}
      {page === 'settings' && (
        <SettingsView
          settings={settings}
          engines={engines}
          presets={presets}
          theme={theme}
          themeColor={themeColor}
          onThemeToggle={toggleTheme}
          onThemeColor={changeThemeColor}
          onToggleMinimizeToTray={toggleMinimizeToTray}
          onChangeAutoStart={changeAutoStart}
          onAddEngine={addEngine}
          onRemoveEngine={removeEngine}
          onAddModels={addModels}
          onRemoveModels={removeModels}
          onExportSettings={exportSettings}
          onImportSettings={importSettings}
          onExportWorkspace={exportWorkspace}
          onImportWorkspace={importWorkspace}
          onOpenReleasePage={openReleasePage}
          onRestoreBackup={async () => {
            try {
              const restored = await window.llama.restoreSettings();
              clearModelScan();
              setSettings(restored);
              setThemeColor(restored.themeColor || 'violet');
              if (restored.modelDirectories.length) await scan(restored.modelDirectories, restored.favorites, restored.recentModels || []);
              setNotice('已恢复最近一次配置备份。');
            } catch (error) {
              setNotice(String(error));
            }
          }}
          onResetSettings={async () => {
            if (!(await confirmDialog({ title: '恢复默认设置', message: '恢复默认设置会清空引擎和模型目录列表（不删除本地文件）。确定继续吗？', confirmLabel: '恢复默认', danger: true }))) return;
            const reset = await window.llama.resetSettings();
            setSettings(reset);
            setThemeColor('violet');
            setPreset(emptyPreset);
            clearModelScan();
            setNotice('已恢复默认设置。');
          }}
        />
      )}
    </section>
    <ConfirmDialog />
    <ToastContainer />
  </main>;
}
