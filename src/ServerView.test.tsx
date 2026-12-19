import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import ServerView from './ServerView';
import type { Preset, ServerState } from './types';

const preset: Preset = {
  id: 'p1',
  name: 'Qwen Daily',
  engineId: 'e1',
  modelPath: 'D:/models/Qwen2.5-7B-Q4_K_M.gguf',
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

const readyState: ServerState = {
  status: 'ready',
  phase: 'ready',
  endpoint: 'http://127.0.0.1:8080',
  command: 'llama-server.exe -m Qwen.gguf --port 8080',
  preset,
};

const noop = () => {};

describe('ServerView quick-connect & status', () => {
  it('renders client quick-connect templates when server is ready', () => {
    const html = renderToStaticMarkup(
      <ServerView
        state={readyState}
        preset={preset}
        presets={[preset]}
        models={[]}
        apiEndpoint="http://127.0.0.1:8080/v1"
        onStart={noop}
        onStop={noop}
        onRestart={noop}
        onOpenWebUI={noop}
        onCopy={noop}
        onClearLogs={noop}
        onOpenLogs={noop}
        onClearDiskLogs={noop}
      />,
    );
    expect(html).toContain('Cherry / OpenWebUI');
    expect(html).toContain('Continue.dev');
    expect(html).toContain('Cline');
    expect(html).toContain('cURL');
  });
});
