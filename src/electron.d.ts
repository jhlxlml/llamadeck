import type { Asset, Diagnostic, Engine, Model, ModelCheckResult, ParameterDefinition, Preset, PreflightCheck, ServerState, Settings, SystemStats } from './types';

declare global {
  interface Window {
    llama: {
      setUnsavedChanges: (dirty: boolean) => void;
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
      checkEngineRelease?: () => Promise<{ tag: string; url: string; publishedAt: string }>;
      scanLibrary?: (value: { directories: string[]; favorites: string[]; recentModels?: string[] }) => Promise<{ models: Model[]; assets: Asset[]; warnings: string[] }>;
      scanModels: (value: { directories: string[]; favorites: string[]; recentModels?: string[] }) => Promise<Model[]>;
      scanAssets: (directories: string[]) => Promise<Asset[]>;
      checkModel: (file: string) => Promise<ModelCheckResult>;
      revealModel?: (file: string) => Promise<boolean>;
      serverState: () => Promise<ServerState>;
      serverStats: () => Promise<SystemStats>;
      startServer: (value: { preset: Preset; engine?: Engine }) => Promise<ServerState>;
      validateServer: (value: { preset: Preset; engine?: Engine }) => Promise<PreflightCheck[]>;
      stopServer: () => Promise<void>;
      chatStart?: (value: { id: string; model?: string; messages: { role: 'system' | 'user' | 'assistant'; content: string | ({ type: 'text'; text: string } | { type: 'image_url'; image_url: { url: string } })[] }[]; temperature?: number; maxTokens?: number }) => Promise<{ id: string }>;
      chatAbort?: () => Promise<boolean>;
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
