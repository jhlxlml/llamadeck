import { useEffect, useState } from 'react';
import UiIcon from '../UiIcon';

type TabKey = 'curl' | 'python' | 'node' | 'cline' | 'cherry' | 'continue';

const TABS: { key: TabKey; label: string }[] = [
  { key: 'curl', label: 'curl' },
  { key: 'python', label: 'Python' },
  { key: 'node', label: 'Node.js' },
  { key: 'cline', label: 'Cline / Roo Code' },
  { key: 'cherry', label: 'Cherry Studio / Cursor' },
  { key: 'continue', label: 'Continue (VS Code)' },
];

export function buildConnectSnippet(tab: TabKey, endpointBase: string, model: string, apiKey: string): string {
  const baseUrl = `${endpointBase}/v1`;
  const key = apiKey.trim() || 'sk-local';
  const modelName = model.trim() || 'local-model';

  switch (tab) {
    case 'curl':
      return `curl ${baseUrl}/chat/completions \\
  -H "Content-Type: application/json" \\
  -H "Authorization: Bearer ${key}" \\
  -d '{
    "model": "${modelName}",
    "messages": [{"role": "user", "content": "Hello!"}],
    "stream": true
  }'`;
    case 'python':
      return `from openai import OpenAI

client = OpenAI(base_url="${baseUrl}", api_key="${key}")
resp = client.chat.completions.create(
    model="${modelName}",
    messages=[{"role": "user", "content": "Hello!"}],
)
print(resp.choices[0].message.content)`;
    case 'node':
      return `import OpenAI from "openai";

const client = new OpenAI({ baseURL: "${baseUrl}", apiKey: "${key}" });
const resp = await client.chat.completions.create({
  model: "${modelName}",
  messages: [{ role: "user", content: "Hello!" }],
});
console.log(resp.choices[0].message.content);`;
    case 'cline':
      return `API Provider : OpenAI Compatible
Base URL     : ${baseUrl}
API Key      : ${key}
Model ID     : ${modelName}`;
    case 'cherry':
      return `提供商类型 : OpenAI 兼容 (OpenAI Compatible)
API 地址   : ${baseUrl}
API 密钥   : ${key}
模型名称   : ${modelName}
（Cursor 请在 Settings → Models → Override OpenAI Base URL 中填入以上地址）`;
    case 'continue':
      return `# ~/.continue/config.yaml
models:
  - name: ${modelName}
    provider: openai
    model: ${modelName}
    apiBase: ${baseUrl}
    apiKey: ${key}`;
  }
}

export default function ConnectGuideModal({
  open,
  endpointBase,
  modelName,
  apiKey,
  onClose,
}: {
  open: boolean;
  endpointBase: string;
  modelName: string;
  apiKey: string;
  onClose: () => void;
}) {
  const [tab, setTab] = useState<TabKey>('curl');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const snippet = buildConnectSnippet(tab, endpointBase, modelName, apiKey);
  const copySnippet = async () => {
    try {
      await navigator.clipboard.writeText(snippet);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1400);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <div className="s-model-modal" role="dialog" aria-modal="true" aria-label="外部客户端接入向导" onClick={onClose}>
      <section onClick={(e) => e.stopPropagation()}>
        <header>
          <div>
            <h2>客户端接入向导</h2>
            <p>已自动带入当前端口、API Key 与模型标识，一键复制即可接入本地 OpenAI 兼容服务</p>
          </div>
          <button type="button" className="s-close" aria-label="关闭" onClick={onClose}>
            <UiIcon name="close" size={18} />
          </button>
        </header>

        <div className="s-connect-tabs" role="tablist" aria-label="客户端类型">
          {TABS.map((item) => (
            <button
              key={item.key}
              type="button"
              role="tab"
              aria-selected={tab === item.key}
              className={`s-kind-pill ${tab === item.key ? 'active' : ''}`}
              onClick={() => {
                setTab(item.key);
                setCopied(false);
              }}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div className="s-connect-code-wrap">
          <pre className="s-connect-code">{snippet}</pre>
          <div className="s-modal-footer">
            <button type="button" className={`primary ${copied ? 'is-copied' : ''}`} onClick={() => void copySnippet()}>
              <UiIcon name={copied ? 'check' : 'copy'} size={14} />
              {copied ? '已复制' : '复制代码 / 配置'}
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
