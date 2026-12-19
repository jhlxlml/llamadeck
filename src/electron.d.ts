import type { AppInfo, AppUpdateInfo, Asset, BenchmarkRecord, Diagnostic, Engine, HardwareSnapshot, InstancePoolSnapshot, Model, ModelCheckResult, ModelDownloadProgress, OnlineModelFile, OnlineModelRepo, OnlineModelSource, ParameterDefinition, Preset, PreflightCheck, ServerSlot, ServerState, Settings, SystemStats } from './types';

declare global {
  interface Window {
    llama: {
      setUnsavedChanges: (dirty: boolean) => void;
      setWindowTheme?: (theme: 'light' | 'dark') => void;
      loadSettings: () => Promise<Settings>;
      saveSettings: (value: Settings) => Promise<void>;
      restoreSettings: () => Promise<Settings>;
      resetSettings: () => Promise<Settings>;
      exportSettings: () => Promise<boolean>;
      importSettings: () => Promise<Settings | undefined>;
      exportWorkspace: () => Promise<boolean>;
      importWorkspace: () => Promise<{ settings: Settings; presets: Preset[] } | undefined>;
      listPresets: () => Promise<Preset[]>;
      savePreset: (value: Preset) => Promise<void>;
      deletePreset: (id: string) => Promise<Preset[]>;
      exportPreset: (value: Preset) => Promise<boolean>;
      importPreset: () => Promise<Preset | undefined>;
      exportDiagnostics: (value: Diagnostic[]) => Promise<boolean>;
      importEngine: (directory: string) => Promise<Engine>;
      engineOptions: (engine: Engine, force?: boolean) => Promise<ParameterDefinition[]>;
      engineDevices?: (engine: Engine) => Promise<{ id: string; label: string }[]>;
      checkEngineRelease?: () => Promise<{ tag: string; url: string; publishedAt: string; assets?: { name: string; url: string; sizeMB: number }[] }>;
      downloadEngineRelease?: (input: { name: string; url: string }) => Promise<Engine | undefined>;
      scanLibrary?: (value: { directories: string[]; favorites: string[]; recentModels?: string[] }) => Promise<{ models: Model[]; assets: Asset[]; warnings: string[] }>;
      scanModels: (value: { directories: string[]; favorites: string[]; recentModels?: string[] }) => Promise<Model[]>;
      scanAssets: (directories: string[]) => Promise<Asset[]>;
      checkModel: (file: string) => Promise<ModelCheckResult>;
      revealModel?: (file: string) => Promise<boolean>;
      searchOnlineModels?: (input: { query?: string; source?: OnlineModelSource; limit?: number }) => Promise<OnlineModelRepo[]>;
      listRepoFiles?: (input: { repoId: string; source?: OnlineModelSource }) => Promise<OnlineModelFile[]>;
      downloadModel?: (input: { id: string; repoId: string; filename: string; url: string; targetDir: string }) => Promise<{ path: string; size: number }>;
      cancelModelDownload?: (id: string) => Promise<boolean>;
      trashModel?: (file: string) => Promise<boolean>;
      cleanupPartFiles?: () => Promise<{ removedCount: number; freedMB: number }>;
      onModelDownloadProgress?: (callback: (progress: ModelDownloadProgress) => void) => () => void;
      serverState: () => Promise<ServerState>;
      serverStats: () => Promise<SystemStats>;
      systemMonitor?: () => Promise<HardwareSnapshot>;
      startServer: (value: { preset: Preset; engine?: Engine }) => Promise<ServerState>;
      validateServer: (value: { preset: Preset; engine?: Engine }) => Promise<PreflightCheck[]>;
      stopServer: (id?: string) => Promise<void>;
      listInstances?: () => Promise<InstancePoolSnapshot>;
      selectInstance?: (id: string) => Promise<InstancePoolSnapshot>;
      stopAllInstances?: () => Promise<void>;
      onPool?: (callback: (snapshot: InstancePoolSnapshot) => void) => () => void;
      chatStart?: (value: { id: string; instanceId?: string; model?: string; messages: { role: 'system' | 'user' | 'assistant'; content: string | ({ type: 'text'; text: string } | { type: 'image_url'; image_url: { url: string } })[] }[]; temperature?: number; maxTokens?: number }) => Promise<{ id: string }>;
      chatAbort?: () => Promise<boolean>;
      listServerModels?: () => Promise<string[]>;
      serverSlots?: () => Promise<ServerSlot[]>;
      listBenchmarks?: () => Promise<BenchmarkRecord[]>;
      saveBenchmark?: (entry: BenchmarkRecord) => Promise<BenchmarkRecord[]>;
      clearBenchmarks?: () => Promise<BenchmarkRecord[]>;
      getLoginAutoStart?: () => Promise<boolean>;
      setLoginAutoStart?: (enabled: boolean) => Promise<boolean>;
      getAppInfo?: () => Promise<AppInfo>;
      checkAppUpdate?: () => Promise<AppUpdateInfo>;
      openDataDir?: () => Promise<string>;
      openExternalUrl?: (url: string) => Promise<void>;
      onChatEvent?: (callback: (payload: { id: string; type: 'delta' | 'done' | 'error'; content?: string; reasoning?: string; message?: string; ttftMs?: number; elapsedMs?: number; completionTokens?: number; tps?: number }) => void) => () => void;
      openWebUI: () => Promise<string>;
      openReleasePage: () => Promise<string>;
      openLogs: () => Promise<string>;
      clearLogs: () => Promise<boolean>;
      runDiagnostics: () => Promise<Diagnostic[]>;
      pickFolder: () => Promise<string | undefined>;
      onLog: (callback: (value: string) => void) => () => void;
      onState: (callback: (value: ServerState) => void) => () => void;
    };
  }
}

export {};
