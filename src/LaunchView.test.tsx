import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import LaunchView from './LaunchView';
import type { Engine, Model, Preset, ServerState } from './types';

const engine: Engine = {
  id: 'e1',
  name: 'llama-cuda',
  path: 'D:/llama',
  executablePath: 'D:/llama/llama-server.exe',
  kind: 'cuda',
  valid: true,
  message: 'OK',
};

const model: Model = {
  path: 'D:/models/Qwen2.5-7B-Q4_K_M.gguf',
  name: 'Qwen2.5-7B-Q4_K_M.gguf',
  size: 4.5 * 1024 * 1024 * 1024,
  blockCount: 28,
  kvHeads: 4,
  headDim: 128,
  favorite: false,
};

const basePreset: Preset = {
  id: 'p1',
  name: 'Qwen Daily',
  launchMode: 'single',
  engineId: 'e1',
  modelPath: model.path,
  loraPaths: [],
  host: '127.0.0.1',
  port: 8080,
  apiKey: '',
  contextSize: 8192,
  gpuLayers: -1,
  parallel: 1,
  temperature: 0.7,
  extraArgs: '',
  officialArgs: {},
};

const stoppedState: ServerState = { status: 'stopped' };

const noop = () => {};

describe('LaunchView layout & features', () => {
  it('renders single-row preset bar, smart auto-tune memory budget, and network endpoint summary', () => {
    const html = renderToStaticMarkup(
      <LaunchView
        preset={basePreset}
        presets={[basePreset]}
        dirty={true}
        engines={[engine]}
        directories={['D:/models']}
        primaryModels={[model]}
        draftModels={[]}
        assets={[]}
        state={stoppedState}
        onChange={noop}
        onSelectPreset={noop}
        onNew={noop}
        onDuplicate={noop}
        onDelete={noop}
        onSave={noop}
        onClearEngine={noop}
        onImport={noop}
        onExport={noop}
      />,
    );
    expect(html).toContain('s-preset-list');
    expect(html).toContain('智能推荐');
    expect(html).toContain('http://127.0.0.1:8080/v1');
    expect(html).not.toContain('s-save-preset');
  });

  it('renders router mode fields with --models-dir and --models-max badges', () => {
    const routerPreset: Preset = { ...basePreset, launchMode: 'router', modelsDir: 'D:/models', modelsMax: 3 };
    const html = renderToStaticMarkup(
      <LaunchView
        preset={routerPreset}
        presets={[routerPreset]}
        dirty={false}
        engines={[engine]}
        directories={['D:/models']}
        primaryModels={[model]}
        draftModels={[]}
        assets={[]}
        state={stoppedState}
        onChange={noop}
        onSelectPreset={noop}
        onNew={noop}
        onDuplicate={noop}
        onDelete={noop}
        onSave={noop}
        onClearEngine={noop}
        onImport={noop}
        onExport={noop}
      />,
    );
    expect(html).toContain('--models-dir');
    expect(html).toContain('--models-max');
    expect(html).toContain('多模型路由 · 3');
    expect(html).toContain('从命令新建预设');
  });
});
