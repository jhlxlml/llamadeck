import { describe, expect, it } from 'vitest';
import { buildConnectSnippet } from './ConnectGuideModal';

describe('ConnectGuideModal snippet builder', () => {
  it('builds curl, python, node, and client snippets with current endpoint, model, and api key', () => {
    const curl = buildConnectSnippet('curl', 'http://127.0.0.1:8080', 'Qwen3-8B', 'secret-key');
    expect(curl).toContain('http://127.0.0.1:8080/v1/chat/completions');
    expect(curl).toContain('Bearer secret-key');
    expect(curl).toContain('"model": "Qwen3-8B"');

    const py = buildConnectSnippet('python', 'http://127.0.0.1:9000', 'Muse-30B', '');
    expect(py).toContain('base_url="http://127.0.0.1:9000/v1"');
    expect(py).toContain('api_key="sk-local"');

    const cline = buildConnectSnippet('cline', 'http://127.0.0.1:8080', 'Gemma-3', '');
    expect(cline).toContain('Base URL     : http://127.0.0.1:8080/v1');
  });
});
