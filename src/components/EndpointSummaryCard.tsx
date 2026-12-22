import { useState } from 'react';
import type { Model, Preset, ServerState } from '../types';
import UiIcon from '../UiIcon';
import { useI18n } from '../i18n-context';

export default function EndpointSummaryCard({
  preset,
  selectedModel,
  state,
}: {
  preset: Preset;
  selectedModel: Model | undefined;
  state: ServerState;
}) {
  const { t } = useI18n();
  const [copiedEndpoint, setCopiedEndpoint] = useState(false);
  const endpointHost = preset.host === '0.0.0.0' ? '127.0.0.1' : (preset.host || '127.0.0.1');
  const endpointBase = `http://${endpointHost}:${preset.port || 8080}`;

  const copyEndpoint = async () => {
    try {
      await navigator.clipboard.writeText(`${endpointBase}/v1`);
      setCopiedEndpoint(true);
      window.setTimeout(() => setCopiedEndpoint(false), 1400);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <div className="s-endpoint-summary">
      <div className="s-endpoint-row">
        <span>{t.launch.endpointUrl}</span>
        <div className="s-endpoint-val">
          <code title={`${endpointBase}/v1`}>{endpointBase}/v1</code>
          <button
            type="button"
            className={`s-endpoint-copy ${copiedEndpoint ? 'is-copied' : ''}`}
            title={copiedEndpoint ? '✓' : t.common.copy}
            aria-label={t.common.copy}
            onClick={() => void copyEndpoint()}
          >
            <UiIcon name={copiedEndpoint ? 'check' : 'copy'} size={13} />
          </button>
        </div>
      </div>
      <div className="s-endpoint-row">
        <span>{t.launch.endpointMode}</span>
        <strong title={preset.launchMode === 'router' ? (preset.modelsDir || '') : (selectedModel?.name || '')}>
          {preset.launchMode === 'router'
            ? `${t.launch.routerMode} · ${preset.modelsMax ?? 2}`
            : `${t.launch.singleMode} · ${selectedModel ? selectedModel.name : '—'}`}
        </strong>
      </div>
      <div className="s-endpoint-row">
        <span>{t.launch.endpointScope}</span>
        <strong>{preset.host === '0.0.0.0' ? t.launch.scopeLan : t.launch.scopeLocal}</strong>
      </div>
      <div className="s-endpoint-row">
        <span>{t.launch.endpointStatus}</span>
        <span className={`s-endpoint-badge ${state.phase || state.status}`}>
          {state.phase === 'ready' ? '运行中' : state.phase === 'starting' ? '启动中' : state.phase === 'failed' ? '异常' : '未启动'}
        </span>
      </div>
    </div>
  );
}
