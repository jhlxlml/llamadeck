import { lazy, Suspense, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import LaunchView from './LaunchView';
import ConfirmDialog from './ConfirmDialog';
import ToastContainer from './ToastContainer';
import CommandPalette, { type PaletteAction } from './CommandPalette';
import UiIcon from './UiIcon';

const ModelsView = lazy(() => import('./ModelsView'));
const ServerView = lazy(() => import('./ServerView'));
const SettingsView = lazy(() => import('./SettingsView'));
const PlaygroundView = lazy(() => import('./PlaygroundView'));
const MonitorView = lazy(() => import('./MonitorView'));
import { inferSpeculativeType, normalizeOfficialArgs } from './command-model';
import { resolveImportedPreset, sanitizePresetForExport } from './utils/preset-import';
import { diffPresetFields } from './preset-diff';
import { diagnoseFailure } from './startup-diagnostics';
import { runtimeLogs } from './runtime-log-store';
import { monitorHistory } from './monitor-history-store';
import { commandDrafts } from './command-drafts';
import { serviceStatus } from './runtime-status';
import { officialViews } from './official-view-state';
import { confirmDialog } from './confirm-dialog';
import { toastStore } from './toast-store';
import { I18nProvider } from './i18n-context';
import { messagesFor } from './i18n';
import { useAppTheme } from './hooks/useAppTheme';
import { useModelLibrary } from './hooks/useModelLibrary';
import { useServerSession } from './hooks/useServerSession';
import type { Engine, HardwareSnapshot, Language, Model, ModelMeta, Preset, Settings, ThemeColor } from './types';

const emptyPreset: Preset = {
  id: 'default',
  name: '默认配置',
  engineId: '',
  modelPath: '',
  loraPaths: [],
  host: '127.0.0.1',
  port: 8080,
  apiKey: '',
  contextSize: 4096,
  gpuLayers: -1,
  parallel: 1,
  temperature: 0.8,
  extraArgs: '',
  officialArgs: { '--parallel': { enabled: false, value: '1' }, '--temp': { enabled: false, value: '0.8' } },
};

type Page = 'launch' | 'models' | 'server' | 'chat' | 'monitor' | 'settings';
type NavGroup = {
  id: 'workspace' | 'runtime' | 'system';
  labelZh: string;
  labelEn: string;
  items: [Page, 'rocket' | 'cube' | 'terminal' | 'message' | 'gauge' | 'settings'][];
};
const navGroups: NavGroup[] = [
  {
    id: 'workspace',
    labelZh: '工作台',
    labelEn: 'Workspace',
    items: [
      ['launch', 'rocket'],
      ['models', 'cube'],
      ['chat', 'message'],
    ],
  },
  {
    id: 'runtime',
    labelZh: '运行与监控',
    labelEn: 'Runtime',
    items: [
      ['server', 'terminal'],
      ['monitor', 'gauge'],
    ],
  },
  {
    id: 'system',
    labelZh: '系统',
    labelEn: 'System',
    items: [['settings', 'settings']],
  },
];

function normalizePreset(value: Preset): Preset {
  const next = {
    ...emptyPreset,
    ...value,
    loraPaths: Array.isArray(value.loraPaths) ? value.loraPaths : [],
    officialArgs: normalizeOfficialArgs(value.officialArgs || {}),
  };
  for (const [flag, field] of [
    ['--ctx-size', 'contextSize'],
    ['--gpu-layers', 'gpuLayers'],
    ['--parallel', 'parallel'],
    ['--temp', 'temperature'],
  ] as const) {
    if (next.officialArgs[flag]) next.officialArgs[flag].value = String(next[field]);
  }
  return next;
}

const pathInDirectory = (file: string | undefined, directory: string) => {
  if (!file) return false;
  const normalizedFile = file.replace(/[\\/]+/g, '/').replace(/\/$/, '').toLowerCase();
  const normalizedDirectory = directory.replace(/[\\/]+/g, '/').replace(/\/$/, '').toLowerCase();
  return normalizedFile === normalizedDirectory || normalizedFile.startsWith(`${normalizedDirectory}/`);
};

export default function SimpleApp() {
  const [page, setPage] = useState<Page>('launch');
  const [settingsTab, setSettingsTab] = useState<'general' | 'paths'>('general');
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [appVersion, setAppVersion] = useState('1.8.1');
  const [hasAppUpdate, setHasAppUpdate] = useState(false);
  const [hardware, setHardware] = useState<HardwareSnapshot | null>(null);
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(
    () => localStorage.getItem('llamadesk-sidebar-collapsed') === '1',
  );
  const toggleSidebar = () => {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      localStorage.setItem('llamadesk-sidebar-collapsed', next ? '1' : '0');
      return next;
    });
  };
  useEffect(() => {
    if (typeof window.llama?.systemMonitor !== 'function') return;
    let active = true;
    const poll = () => {
      if (document.visibilityState === 'hidden') return;
      window.llama.systemMonitor!().then((snap) => {
        if (!active) return;
        monitorHistory.push(snap);
        setHardware(snap);
      }).catch(() => {});
    };
    poll();
    const timer = window.setInterval(poll, 15000);
    return () => { active = false; window.clearInterval(timer); };
  }, []);
  const [settings, setSettings] = useState<Settings>({ language: 'zh-CN', modelDirectories: [], engines: [], favorites: [] });
  const [preset, setPreset] = useState<Preset>(emptyPreset);
  const [presets, setPresets] = useState<Preset[]>([]);
  const [query, setQuery] = useState('');
  const contentRef = useRef<HTMLElement>(null);

  const setNotice = (message: string) => {
    if (message) toastStore.push(message);
    else toastStore.clear();
  };

  const { theme, themeColor, toggleTheme, setThemeColor } = useAppTheme();
  const { models, setModels, assets, modelsLoading, primaryModels, draftModels, scan, clearModelScan, invalidateScan } =
    useModelLibrary(setNotice);
  const engines = settings.engines || [];
  const activeEngineId =
    (settings.activeEngineId && engines.some((e) => e.id === settings.activeEngineId && e.valid)
      ? settings.activeEngineId
      : '') ||
    engines.find((e) => e.valid)?.id ||
    '';
  const {
    state,
    setState,
    pool,
    preflight,
    preflightLoading,
    running,
    apiEndpoint,
    start,
    startPreset,
    stop,
    selectInstance,
    stopAllInstances,
    restart,
    openWebUI,
    openLogs,
    clearDiskLogs,
  } = useServerSession({ preset, engines, activeEngineId, normalizePreset, onNotice: setNotice });

  const commandPending = useSyncExternalStore(commandDrafts.subscribe, () => commandDrafts.pending(preset.id));
  const anyCommandPending = useSyncExternalStore(commandDrafts.subscribe, commandDrafts.hasPending);
  const { className: statusClass, label: statusLabel } = serviceStatus(state);
  const t = messagesFor(settings.language);

  useEffect(() => {
    contentRef.current?.scrollTo({ top: 0, left: 0 });
  }, [page]);

  useEffect(() => {
    let active = true;
    window.llama?.getAppInfo?.().then((info) => {
      if (active && info?.version) setAppVersion(info.version);
    }).catch(() => {});
    const timer = window.setTimeout(() => {
      window.llama?.checkAppUpdate?.().then((res) => {
        if (active && res?.hasUpdate) setHasAppUpdate(true);
      }).catch(() => {});
    }, 3000);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, []);

  useEffect(() => {
    const onShortcut = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key === '/') {
        event.preventDefault();
        setShortcutsOpen((prev) => !prev);
      } else if (event.key === 'Escape' && shortcutsOpen) {
        setShortcutsOpen(false);
      }
    };
    window.addEventListener('keydown', onShortcut);
    return () => window.removeEventListener('keydown', onShortcut);
  }, [shortcutsOpen]);

  const saveSettings = async (next: Settings) => {
    await window.llama.saveSettings(next);
    setSettings(next);
  };

  useEffect(() => {
    let active = true;
    const failure = (error: unknown) => {
      if (active) setNotice(String(error));
    };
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
    const unsubscribeState = window.llama.onState((next) => {
      if (active) {
        setState(
          next.status === 'failed'
            ? { ...next, diagnostic: next.diagnostic || diagnoseFailure(next.message || '服务启动失败') }
            : next,
        );
      }
    });
    const unsubscribeLog = window.llama.onLog(runtimeLogs.append);
    const unhandled = (event: PromiseRejectionEvent) => {
      event.preventDefault();
      failure(event.reason);
    };
    window.addEventListener('unhandledrejection', unhandled);
    return () => {
      active = false;
      invalidateScan();
      if (typeof unsubscribeState === 'function') unsubscribeState();
      if (typeof unsubscribeLog === 'function') unsubscribeLog();
      window.removeEventListener('unhandledrejection', unhandled);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const addEngine = async () => {
    const directory = await window.llama.pickFolder();
    if (!directory) return;
    const engine = await window.llama.importEngine(directory);
    if (!engine.valid) {
      setNotice(engine.message);
      return;
    }
    await saveSettings({ ...settings, engines: [...engines.filter((item) => item.path !== engine.path), engine], activeEngineId: engine.id });
    setNotice(`已添加并启用引擎：${engine.name}`);
  };

  const removeEngine = async (engine: Engine) => {
    const remaining = engines.filter((item) => item.id !== engine.id);
    const nextActiveId =
      activeEngineId === engine.id ? remaining.find((item) => item.valid)?.id || '' : settings.activeEngineId || '';
    await saveSettings({ ...settings, engines: remaining, activeEngineId: nextActiveId });
    if (activeEngineId === engine.id && nextActiveId) {
      const fb = remaining.find((item) => item.id === nextActiveId);
      setNotice(`已自动切换至备用引擎：${fb?.name || nextActiveId}`);
    }
  };

  const clearEngine = () => {
    if (!preset.engineId) return;
    setPreset((current) => ({ ...current, engineId: '' }));
    setNotice('已取消当前引擎选择。引擎记录仍保留在设置中。');
  };

  const addModels = async () => {
    const directory = await window.llama.pickFolder();
    if (!directory) return;
    const directories = settings.modelDirectories.includes(directory)
      ? settings.modelDirectories
      : [...settings.modelDirectories, directory];
    await saveSettings({ ...settings, modelDirectories: directories });
    await scan(directories, settings.favorites, settings.recentModels || []);
  };

  const removeModels = async (directory: string) => {
    const directories = settings.modelDirectories.filter((item) => item !== directory);
    const retained = (file: string | undefined) => Boolean(file && directories.some((item) => pathInDirectory(file, item)));
    await saveSettings({ ...settings, modelDirectories: directories });
    clearModelScan();
    setPreset((current) => ({
      ...current,
      modelPath: retained(current.modelPath) ? current.modelPath : '',
      draftModelPath: retained(current.draftModelPath) ? current.draftModelPath : undefined,
      mmprojPath: retained(current.mmprojPath) ? current.mmprojPath : undefined,
      loraPaths: (current.loraPaths || []).filter(retained),
    }));
    setNotice('已移除模型目录；不再属于已添加目录的模型选择已清除，源文件未删除。');
    if (directories.length) await scan(directories, settings.favorites, settings.recentModels || []);
  };

  const openReleasePage = async () => {
    const url = 'https://github.com/ggml-org/llama.cpp/releases';
    try {
      if (typeof window.llama.openReleasePage === 'function') {
        await window.llama.openReleasePage();
        return;
      }
      window.open(url, '_blank', 'noopener,noreferrer');
    } catch (error) {
      setNotice(`无法打开官方发布页：${String(error)}`);
    }
  };

  const copyText = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setNotice(`${label}已复制。`);
    } catch {
      setNotice('复制失败，请检查系统剪贴板权限。');
    }
  };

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
    setPresets((items) =>
      items.some((item) => item.id === next.id) ? items.map((item) => (item.id === next.id ? next : item)) : [...items, next],
    );
    setNotice(`已保存配置：${next.name}`);
  };

  const shortcutRef = useRef({ page, running, start, savePreset });
  shortcutRef.current = { page, running, start, savePreset };
  useEffect(() => {
    const onShortcut = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey)) return;
      if (event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setPaletteOpen((prev) => !prev);
        return;
      }
      const { page: currentPage, running: isRunning, start: runStart, savePreset: runSave } = shortcutRef.current;
      if (currentPage !== 'launch') return;
      const target = event.target as HTMLElement | null;
      const inEditable = Boolean(
        target && (target.tagName === 'TEXTAREA' || target.tagName === 'INPUT' || target.tagName === 'SELECT' || target.isContentEditable),
      );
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
    const copy = normalizePreset({ ...preset, id: crypto.randomUUID(), name: `${preset.name || '未命名配置'} (副本)` });
    await window.llama.savePreset(copy);
    setPresets((items) => [...items, copy]);
    setPreset(copy);
    setNotice(`已复制配置：${copy.name}`);
  };

  const deletePreset = async (item: Preset) => {
    if (
      !(await confirmDialog({
        title: '删除配置',
        message: `确定删除配置“${item.name}”吗？此操作无法撤销。`,
        confirmLabel: '删除',
        danger: true,
      }))
    ) {
      return;
    }
    const remaining = (await window.llama.deletePreset(item.id)).map(normalizePreset);
    commandDrafts.clear(item.id);
    officialViews.clear(item.id);
    setPresets(remaining);
    if (item.id === preset.id) setPreset(remaining[0] || { ...emptyPreset, id: crypto.randomUUID(), name: '新配置' });
  };

  const useModelAsset = async (model: Model) => {
    const kind = model.kind || 'model';
    if (kind === 'mmproj') setPreset({ ...preset, mmprojPath: model.path });
    else if (kind === 'draft') {
      const inferred = inferSpeculativeType(model.path);
      const isDflash = inferred === 'draft-dflash' || inferred === 'draft-dflash2';
      setPreset({
        ...preset,
        draftModelPath: model.path,
        speculativeType: inferred,
        ...(isDflash ? { draftMax: preset.draftMax || 15, draftGpuLayers: preset.draftGpuLayers ?? -1 } : {}),
      });
    }
    else if (kind === 'lora') setPreset({ ...preset, loraPaths: [model.path] });
    else setPreset({ ...preset, modelPath: model.path });
    const recentModels = [model.path, ...(settings.recentModels || []).filter((p) => p !== model.path)].slice(0, 12);
    await saveSettings({ ...settings, recentModels });
    setModels((items) => items.map((item) => (item.path === model.path ? { ...item, lastUsed: Date.now() } : item)));
    setPage('launch');
  };

  const toggleFavorite = async (model: Model) => {
    const isFav = settings.favorites.includes(model.path);
    const favorites = isFav ? settings.favorites.filter((p) => p !== model.path) : [...settings.favorites, model.path];
    await saveSettings({ ...settings, favorites });
    setModels((items) => items.map((item) => (item.path === model.path ? { ...item, favorite: !isFav } : item)));
  };

  const changeThemeColor = async (color: ThemeColor) => {
    setThemeColor(color);
    await saveSettings({ ...settings, themeColor: color });
  };
  const toggleMinimizeToTray = async (minimizeToTray: boolean) => {
    await saveSettings({ ...settings, minimizeToTray });
    setNotice(minimizeToTray ? '已开启关闭窗口时最小化到托盘。' : '已关闭最小化到托盘，关闭窗口将直接退出。');
  };
  const changeAutoStart = async (autoStartPresetId: string) => {
    await saveSettings({ ...settings, autoStartPresetId });
    setNotice(autoStartPresetId ? '已设置应用启动时自动拉起该预设。' : '已关闭启动时自动拉起服务。');
  };
  const changeLanguage = async (language: Language) => {
    await saveSettings({ ...settings, language });
    setNotice(language === 'en' ? 'Language switched to English.' : '界面语言已切换为简体中文。');
  };
  const updateModelMeta = async (modelPath: string, meta: ModelMeta) => {
    await saveSettings({ ...settings, modelMeta: { ...(settings.modelMeta || {}), [modelPath]: meta } });
    setNotice('模型标签与备注已保存。');
  };

  const exportSettings = async () => { if (await window.llama.exportSettings()) setNotice('设置已导出。'); };
  const importSettings = async () => {
    const imported = await window.llama.importSettings();
    if (!imported) return;
    setSettings(imported);
    setThemeColor(imported.themeColor || 'violet');
    if (imported.modelDirectories.length) await scan(imported.modelDirectories, imported.favorites, imported.recentModels || []);
    else clearModelScan();
    setNotice('设置已导入，模型和引擎路径将按当前电脑实际情况重新验证。');
  };
  const exportWorkspace = async () => { if (await window.llama.exportWorkspace()) setNotice('工作区已导出（包含设置和全部预设）。'); };
  const importWorkspace = async () => {
    const bundle = await window.llama.importWorkspace();
    if (!bundle) return;
    const nextPresets = bundle.presets.map(normalizePreset);
    setSettings(bundle.settings);
    setPresets(nextPresets);
    setPreset(nextPresets[0] || { ...emptyPreset, id: crypto.randomUUID(), name: '新配置' });
    setThemeColor(bundle.settings.themeColor || 'violet');
    if (bundle.settings.modelDirectories.length) await scan(bundle.settings.modelDirectories, bundle.settings.favorites, bundle.settings.recentModels || []);
    else clearModelScan();
    setNotice(`工作区已导入，恢复 ${nextPresets.length} 个预设。`);
  };

  const savedCurrentPreset = presets.find((item) => item.id === preset.id);
  const changedFields = diffPresetFields(savedCurrentPreset ? normalizePreset(savedCurrentPreset) : undefined, normalizePreset(preset));
  const presetDirty = changedFields.length > 0;
  const meaningfulChanges =
    presetDirty &&
    Boolean(savedCurrentPreset || preset.engineId || preset.modelPath || preset.extraArgs || Object.values(preset.officialArgs).some((item) => item.enabled));
  const unsavedDetails = [
    ...(meaningfulChanges ? changedFields : []),
    ...(anyCommandPending ? ['参数汇总中有未应用的手动命令'] : []),
  ];
  const unsavedDetailsRef = useRef<{ name: string; items: string[] }>({ name: '', items: [] });
  unsavedDetailsRef.current = { name: preset.name || '当前配置', items: unsavedDetails };
  useEffect(() => {
    if (typeof window.llama.setUnsavedChanges === 'function') window.llama.setUnsavedChanges(meaningfulChanges || anyCommandPending);
  }, [meaningfulChanges, anyCommandPending]);

  useEffect(() => {
    if (typeof window.llama?.onConfirmQuit !== 'function') return;
    return window.llama.onConfirmQuit(async ({ requestId }) => {
      const { name, items } = unsavedDetailsRef.current;
      const detailText = items.length ? `未保存项目：${items.join('、')}。` : '配置或参数汇总有未保存的修改。';
      const confirmed = await confirmDialog({
        title: `退出前确认（${name}）`,
        message: `${detailText}退出会丢弃这些修改，并停止正在运行的服务。`,
        confirmLabel: '退出并放弃修改',
        cancelLabel: '返回编辑',
        danger: true,
      });
      window.llama?.replyConfirmQuit?.(requestId, confirmed);
    });
  }, []);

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
    try {
      const shareable = sanitizePresetForExport(normalizePreset(preset));
      if (await window.llama.exportPreset(shareable)) {
        setNotice('已导出脱敏分享配置（已自动移除 API Key、本机绝对路径与引擎信息）。');
      }
    } catch (error) { setNotice(`导出失败：${String(error)}`); }
  };
  const importPreset = async () => {
    if ((meaningfulChanges || commandPending) && !(await confirmDialog({ title: '导入配置', message: '导入会切换到新配置，未保存的表单修改将被放弃；命令草稿会保留。是否继续？', confirmLabel: '继续导入' }))) return;
    try {
      const imported = await window.llama.importPreset();
      if (!imported) return;
      const { preset: resolved, matched, missing } = resolveImportedPreset(
        normalizePreset({ ...imported, id: crypto.randomUUID() }),
        primaryModels,
        draftModels,
        assets,
        settings.modelDirectories,
      );
      await window.llama.savePreset(resolved);
      setPresets((items) => [...items, resolved]);
      setPreset(resolved);
      const summaryParts = [
        matched.length ? `已自动匹配 ${matched.length} 项本地模型/资产` : '',
        missing.length ? `未找到：${missing.slice(0, 2).join('、')}${missing.length > 2 ? '…' : ''}` : '',
      ].filter(Boolean);
      setNotice(`已导入配置「${resolved.name}」${summaryParts.length ? `（${summaryParts.join('；')}）` : ''}。`);
    } catch (error) { setNotice(`导入失败：${String(error)}`); }
  };

  const paletteActions: PaletteAction[] = [
    ...navGroups.flatMap((g) =>
      g.items.map(([id, icon]) => ({
        id: `nav-${id}`,
        group: '页面',
        label: t.title[id],
        icon,
        run: () => setPage(id),
      })),
    ),
    {
      id: 'act-toggle-server',
      group: '服务',
      label: running ? t.common.stop : t.common.start,
      icon: running ? 'stop' : 'play',
      run: () => void (running ? stop() : start()),
    },
    ...(state.status === 'ready'
      ? [
          { id: 'act-webui', group: '服务', label: t.common.openWebUI, icon: 'external' as const, run: () => void openWebUI() },
          { id: 'act-copy-api', group: '服务', label: '复制 OpenAI API 地址', hint: apiEndpoint, icon: 'copy' as const, run: () => void copyText(apiEndpoint, 'API 地址') },
        ]
      : []),
    { id: 'act-theme', group: '外观', label: theme === 'light' ? t.settings.darkMode : t.settings.lightMode, icon: theme === 'light' ? 'moon' : 'sun', run: toggleTheme },
    { id: 'act-sidebar', group: '外观', label: sidebarCollapsed ? '展开侧栏' : '收起侧栏', icon: 'panel-left', run: toggleSidebar },
    {
      id: 'act-shortcuts',
      group: '帮助',
      label: '快捷键总览',
      hint: 'Ctrl+/',
      icon: 'info',
      run: () => setShortcutsOpen(true),
    },
    ...presets.map((item) => ({
      id: `preset-${item.id}`,
      group: '预设',
      label: item.name,
      hint: `:${item.port}`,
      icon: 'sliders' as const,
      run: () => {
        setPage('launch');
        void selectPreset(item);
      },
    })),
    ...primaryModels.slice(0, 12).map((model) => ({
      id: `model-${model.path}`,
      group: '模型',
      label: model.name,
      hint: model.quantization || 'GGUF',
      icon: 'cube' as const,
      run: () => void useModelAsset(model),
    })),
  ];

  const activeModelShort = (() => {
    const activePreset = state.preset || preset;
    if (pool.runningCount > 1) return settings.language === 'en' ? `${pool.runningCount} instances active` : `${pool.runningCount} 个实例并行运行`;
    if (activePreset.launchMode === 'router') return settings.language === 'en' ? 'Router multi-model' : '多模型路由模式';
    const matched = models.find((m) => m.path === activePreset.modelPath)?.name || activePreset.modelPath?.split(/[\\/]/).pop();
    return matched ? matched.replace(/\.gguf$/i, '') : activePreset.name || 'LlamaDeck';
  })();

  return (
    <I18nProvider language={settings.language}>
      <main className={`simple-app ${theme} theme-${themeColor}`}>
        <aside className={`s-sidebar ${sidebarCollapsed ? 'collapsed' : ''}`}>
          <div className="s-logo">
            <div className="s-logo-mark" title="LlamaDeck"><UiIcon name="logo" size={18} /></div>
            <div className="s-brand">
              <strong>LLAMA<span>DECK</span></strong>
              <small>Studio <em className="s-ver-tag">v{appVersion.split('.').slice(0, 2).join('.')}</em></small>
            </div>
            <div className="s-logo-actions">
              <button
                type="button"
                className="s-theme-toggle"
                title={theme === 'light' ? t.settings.darkMode : t.settings.lightMode}
                aria-label={theme === 'light' ? t.settings.darkMode : t.settings.lightMode}
                onClick={toggleTheme}
              >
                <UiIcon name={theme === 'light' ? 'moon' : 'sun'} size={15} />
              </button>
              <button
                type="button"
                className="s-theme-toggle s-collapse-btn"
                title={sidebarCollapsed ? (settings.language === 'en' ? 'Expand sidebar' : '展开侧栏') : (settings.language === 'en' ? 'Collapse sidebar' : '收起侧栏')}
                aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
                onClick={toggleSidebar}
              >
                <UiIcon name="panel-left" size={15} />
              </button>
            </div>
          </div>

          <button
            type="button"
            className="s-palette-trigger"
            title="快捷命令面板 (Ctrl+K)"
            aria-label="打开快捷命令面板"
            onClick={() => setPaletteOpen(true)}
          >
            <UiIcon name="search" size={14} />
            <span className="s-nav-label">快捷搜索…</span>
            <kbd className="s-nav-badge">Ctrl K</kbd>
          </button>

          <nav className="s-nav-groups" aria-label="Primary Navigation">
            {navGroups.map((group) => (
              <div key={group.id} className="s-nav-group">
                <div className="s-nav-section-label">
                  {settings.language === 'en' ? group.labelEn : group.labelZh}
                </div>
                {group.items.map(([id, icon]) => {
                  const label = t.nav[id];
                  return (
                    <button
                      key={id}
                      type="button"
                      className={page === id ? 'active' : ''}
                      aria-current={page === id ? 'page' : undefined}
                      aria-label={label}
                      title={label}
                      onClick={() => setPage(id)}
                    >
                      <span className="s-nav-icon-wrap"><UiIcon name={icon} size={17} /></span>
                      <span className="s-nav-label">{label}</span>
                      {id === 'launch' && (presetDirty || commandPending) && (
                        <span className="s-nav-dot warning" title="未保存修改" />
                      )}
                      {id === 'models' && models.length > 0 && (
                        <span className="s-nav-badge">{models.length}</span>
                      )}
                      {id === 'chat' && state.status === 'ready' && (
                        <span className="s-nav-dot ready" title="服务就绪" />
                      )}
                      {id === 'server' && pool.runningCount > 0 && (
                        <span className="s-nav-badge live">{pool.runningCount}</span>
                      )}
                      {id === 'settings' && hasAppUpdate && (
                        <span className="s-nav-dot warning" title="发现 LlamaDeck 新版本" />
                      )}
                    </button>
                  );
                })}
              </div>
            ))}
          </nav>

          {hardware && (() => {
            const gpu = hardware.gpus?.[0];
            const usedGB = gpu ? (gpu.memUsedMB / 1024).toFixed(1) : (hardware.memory.usedMB / 1024).toFixed(1);
            const totalGB = gpu ? (gpu.memTotalMB / 1024).toFixed(1) : (hardware.memory.totalMB / 1024).toFixed(1);
            const pct = gpu && gpu.memTotalMB > 0
              ? Math.min(100, Math.round((gpu.memUsedMB / gpu.memTotalMB) * 100))
              : Math.min(100, Math.round(hardware.memory.usedPercent || 0));
            const label = gpu ? gpu.name.replace(/^NVIDIA\s+GeForce\s+/i, '').replace(/^AMD\s+Radeon\s+/i, '') : '系统内存';
            return (
              <button
                type="button"
                className="s-sidebar-hw"
                title={`${label} · ${usedGB} / ${totalGB} GB${gpu?.tempC != null ? ` · ${gpu.tempC.toFixed(1)}°C` : ''}`}
                onClick={() => setPage('monitor')}
              >
                <div className="s-sidebar-hw-head">
                  <span className="s-sidebar-hw-name"><UiIcon name="cpu" size={13} />{label}</span>
                  <span className="s-sidebar-hw-val">
                    {usedGB}/{totalGB}G{gpu?.tempC != null ? ` · ${Math.round(gpu.tempC)}°C` : ''}
                  </span>
                </div>
                <div className="s-sidebar-hw-bar">
                  <i className={pct >= 88 ? 'hot' : pct >= 68 ? 'warm' : 'cool'} style={{ width: `${pct}%` }} />
                </div>
              </button>
            );
          })()}

          <div className={`s-sidebar-card ${statusClass}`}>
            <button
              type="button"
              className={`s-state ${statusClass}`}
              aria-label={statusLabel}
              title={`${statusLabel} · ${activeModelShort}`}
              onClick={() => setPage('server')}
            >
              <i className="s-beacon" />
              <div className="s-state-info">
                <div className="s-state-top">
                  <span className="s-state-text">{statusLabel}</span>
                  {running && <small className="s-state-port">:{state.preset?.port || preset.port}</small>}
                </div>
                <small className="s-state-model" title={activeModelShort}>{activeModelShort}</small>
              </div>
            </button>
            <div className="s-sidebar-card-actions">
              {running ? (
                <>
                  {state.status === 'ready' && (
                    <button type="button" className="s-mini-btn" title={t.common.openWebUI} aria-label={t.common.openWebUI} onClick={openWebUI}>
                      <UiIcon name="external" size={14} />
                    </button>
                  )}
                  <button
                    type="button"
                    className="s-mini-btn danger"
                    disabled={state.phase === 'stopping'}
                    title={t.common.stop}
                    aria-label={t.common.stop}
                    onClick={() => void stop()}
                  >
                    <UiIcon name="stop" size={14} />
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  className="s-mini-btn primary"
                  title={t.common.start}
                  aria-label={t.common.start}
                  onClick={() => void start()}
                >
                  <UiIcon name="play" size={14} />
                </button>
              )}
            </div>
          </div>
        </aside>
        <section className={`s-main ${page === 'chat' ? 's-main-immersive' : ''}`} ref={contentRef}>
          <div className="s-window-dragbar" aria-hidden="true" />
          <div key={page} className="s-page-stage">
          <Suspense fallback={<div className="s-card s-chat-offline"><p>加载视图中…</p></div>}>
          {page === 'launch' && <LaunchView preset={preset} presets={presets} dirty={presetDirty || commandPending} engines={engines} activeEngineId={activeEngineId} directories={settings.modelDirectories} primaryModels={primaryModels} draftModels={draftModels} assets={assets} state={state} hardware={hardware} preflight={preflight} preflightLoading={preflightLoading} onStart={() => void start()} onStop={() => void stop()} onOpenWebUI={openWebUI} onOpenEngineSettings={() => { setSettingsTab('paths'); setPage('settings'); }} onChange={setPreset} onSelectPreset={selectPreset} onNew={newPreset} onDuplicate={duplicatePreset} onDelete={deletePreset} onSave={savePreset} onSaveAndRestart={async () => { await savePreset(); await restart(); }} onClearEngine={clearEngine} onImport={importPreset} onExport={exportPreset} onCreateFromCommand={async (next) => { const normalized = normalizePreset(next); await window.llama.savePreset(normalized); setPresets((items) => [...items, normalized]); setPreset(normalized); setNotice(`已从命令创建预设：${normalized.name}`); }} onAddEngine={addEngine} onAddModels={addModels} />}
          {page === 'models' && <ModelsView models={models} engines={engines} hardware={hardware} loading={modelsLoading} query={query} directories={settings.modelDirectories} defaultDownloadDir={settings.modelDownloadDir} modelMeta={settings.modelMeta} onQuery={setQuery} onAddDirectory={addModels} onScan={() => scan(settings.modelDirectories, settings.favorites, settings.recentModels || [])} onRemoveDirectory={removeModels} onUse={useModelAsset} onUseAndStart={async (model) => { const nextPreset = normalizePreset({ ...preset, launchMode: 'single', modelPath: model.path }); setPreset(nextPreset); await startPreset(nextPreset); setPage('server'); }} onToggleFavorite={toggleFavorite} onUpdateMeta={updateModelMeta} onCheck={(model) => window.llama.checkModel(model.path)} />}
          {page === 'server' && <ServerView state={state} pool={pool} preset={state.preset || preset} presets={presets} models={models} apiEndpoint={apiEndpoint} onStart={start} onStartPreset={startPreset} onStop={stop} onSelectInstance={selectInstance} onStopAll={stopAllInstances} onRestart={restart} onOpenWebUI={openWebUI} onCopy={copyText} onClearLogs={runtimeLogs.clear} onOpenLogs={openLogs} onClearDiskLogs={clearDiskLogs} />}
          {page === 'chat' && <PlaygroundView state={state} pool={pool} preset={state.preset || preset} models={models} hardware={hardware} onGoLaunch={() => setPage('launch')} onStart={start} onSelectInstance={selectInstance} />}
          {page === 'monitor' && <MonitorView state={state} />}
          {page === 'settings' && (
            <SettingsView
              key={settingsTab}
              initialTab={settingsTab}
              settings={settings}
              engines={engines}
              activeEngineId={activeEngineId}
              hardware={hardware}
              presets={presets}
              theme={theme}
              themeColor={themeColor}
              onThemeToggle={toggleTheme}
              onThemeColor={changeThemeColor}
              onLanguageChange={changeLanguage}
              onToggleMinimizeToTray={toggleMinimizeToTray}
              onToggleAutoRestart={(enabled) => void saveSettings({ ...settings, autoRestartOnCrash: enabled })}
              onToggleDesktopNotifications={(enabled) => void saveSettings({ ...settings, desktopNotifications: enabled })}
              onChangeGpuTempAlert={(tempC) => void saveSettings({ ...settings, gpuTempAlertC: tempC })}
              onChangeAutoStart={changeAutoStart}
              onAddEngine={addEngine}
              onSelectEngine={async (engineId) => {
                const target = engines.find((e) => e.id === engineId);
                if (!target) return;
                await saveSettings({ ...settings, activeEngineId: engineId });
                setNotice(`已切换当前引擎：${target.name}`);
              }}
              onRegisterEngine={async (engine) => {
                if (!engine.valid) { setNotice(engine.message); return; }
                await saveSettings({ ...settings, engines: [...engines.filter((item) => item.path !== engine.path), engine], activeEngineId: engine.id });
                setNotice(`已下载并启用引擎：${engine.name}`);
              }}
              onRemoveEngine={removeEngine}
              onAddModels={addModels}
              onRemoveModels={removeModels}
              onChangeDownloadDir={async (kind, directory) => {
                const next = { ...settings };
                if (kind === 'engine') next.engineDownloadDir = directory;
                else if (kind === 'model') {
                  next.modelDownloadDir = directory;
                  if (directory && !next.modelDirectories.some((d) => d.toLowerCase() === directory.toLowerCase())) {
                    next.modelDirectories = [...next.modelDirectories, directory];
                  }
                } else if (kind === 'update') next.updateDownloadDir = directory;
                await saveSettings(next);
                if (kind === 'model' && directory) await scan(next.modelDirectories, next.favorites, next.recentModels || []);
                setNotice(directory ? `已更新下载目录：${directory}` : '已恢复默认下载目录');
              }}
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
                } catch (error) { setNotice(String(error)); }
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
          </Suspense>
          </div>
        </section>
        <CommandPalette open={paletteOpen} actions={paletteActions} onClose={() => setPaletteOpen(false)} />
        {shortcutsOpen && (
          <div className="s-model-modal" role="dialog" aria-modal="true" aria-label="快捷键总览" onClick={() => setShortcutsOpen(false)}>
            <section className="s-shortcuts-modal" onClick={(e) => e.stopPropagation()}>
              <header>
                <div>
                  <h2>快捷键总览</h2>
                  <p>高频操作均可通过键盘快速触达</p>
                </div>
                <button type="button" className="s-close" aria-label="关闭快捷键总览" onClick={() => setShortcutsOpen(false)}>
                  <UiIcon name="close" size={18} />
                </button>
              </header>
              <div className="s-shortcut-list">
                {[
                  ['Ctrl + K', '打开全局快捷命令面板（切页 / 切预设 / 切模型 / 启停服务）'],
                  ['Ctrl + /', '打开或关闭当前快捷键总览'],
                  ['Enter', '在配置名输入框保存预设 / 在测试台发送消息'],
                  ['Shift + Enter', '在对话测试台输入框中换行'],
                  ['Ctrl + V', '在对话测试台直接粘贴剪贴板图片（多模态）'],
                  ['Esc', '关闭当前弹窗、下拉选单或命令面板'],
                ].map(([keys, desc]) => (
                  <div key={keys} className="s-shortcut-row">
                    <span>{desc}</span>
                    <kbd>{keys}</kbd>
                  </div>
                ))}
              </div>
            </section>
          </div>
        )}
        <ConfirmDialog />
        <ToastContainer />
      </main>
    </I18nProvider>
  );
}
