import { useEffect, useState } from 'react';
import type { Engine, Model, Preset, ServerState } from '../types';
import UiIcon from '../UiIcon';
import { useI18n } from '../i18n-context';
import ConnectGuideModal from './ConnectGuideModal';

export default function EndpointSummaryCard({
  preset,
  selectedEngine,
  selectedModel,
  state,
  onOpenEngineSettings,
}: {
  preset: Preset;
  selectedEngine?: Engine;
  selectedModel: Model | undefined;
  state: ServerState;
  onOpenEngineSettings?: () => void;
}) {
  const { t } = useI18n();
  const [copiedEndpoint, setCopiedEndpoint] = useState(false);
  const [copiedLan, setCopiedLan] = useState(false);
  const [lanIp, setLanIp] = useState('');
  const [guideOpen, setGuideOpen] = useState(false);
  const endpointHost = preset.host === '0.0.0.0' ? '127.0.0.1' : (preset.host || '127.0.0.1');
  const endpointBase = `http://${endpointHost}:${preset.port || 8080}`;
  const lanBase = preset.host === '0.0.0.0' && lanIp ? `http://${lanIp}:${preset.port || 8080}` : '';

  useEffect(() => {
    if (preset.host !== '0.0.0.0' || lanIp) return;
    window.llama?.getAppInfo?.().then((info) => {
      if (info?.lanIps?.length) setLanIp(info.lanIps[0]);
    }).catch(() => {});
  }, [preset.host, lanIp]);

  const copyEndpoint = async () => {
    try {
      await navigator.clipboard.writeText(`${endpointBase}/v1`);
      setCopiedEndpoint(true);
      window.setTimeout(() => setCopiedEndpoint(false), 1400);
    } catch {
      // ignore clipboard errors
    }
  };

  const copyLanEndpoint = async () => {
    if (!lanBase) return;
    try {
      await navigator.clipboard.writeText(`${lanBase}/v1`);
      setCopiedLan(true);
      window.setTimeout(() => setCopiedLan(false), 1400);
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
          <button
            type="button"
            className="s-endpoint-copy"
            title="外部客户端接入向导"
            aria-label="外部客户端接入向导"
            onClick={() => setGuideOpen(true)}
          >
            <UiIcon name="terminal" size={13} />
          </button>
        </div>
      </div>
      <div className="s-endpoint-row">
        <span>{t.launch.engine}</span>
        {onOpenEngineSettings ? (
          <button
            type="button"
            className={`s-endpoint-link ${selectedEngine?.valid ? '' : 'warn'}`}
            title="前往设置页切换引擎"
            onClick={onOpenEngineSettings}
          >
            <span>
              {selectedEngine
                ? `${selectedEngine.name} · ${(selectedEngine.kind || 'unknown').toUpperCase()}`
                : '未选择引擎'}
            </span>
          </button>
        ) : (
          <strong>{selectedEngine ? `${selectedEngine.name} · ${(selectedEngine.kind || 'unknown').toUpperCase()}` : '—'}</strong>
        )}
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
      {lanBase && (
        <div className="s-endpoint-row">
          <span>局域网地址</span>
          <div className="s-endpoint-val">
            <code title={`${lanBase}/v1`}>{lanBase}/v1</code>
            <button
              type="button"
              className={`s-endpoint-copy ${copiedLan ? 'is-copied' : ''}`}
              title={copiedLan ? '已复制局域网地址' : '复制局域网 API 地址'}
              aria-label="复制局域网 API 地址"
              onClick={() => void copyLanEndpoint()}
            >
              <UiIcon name={copiedLan ? 'check' : 'copy'} size={13} />
            </button>
          </div>
        </div>
      )}
      <div className="s-endpoint-row">
        <span>{t.launch.endpointStatus}</span>
        <span className={`s-endpoint-badge ${state.phase || state.status}`}>
          {state.phase === 'ready' ? '运行中' : state.phase === 'starting' ? '启动中' : state.phase === 'failed' ? '异常' : '未启动'}
        </span>
      </div>
      <ConnectGuideModal
        open={guideOpen}
        endpointBase={lanBase || endpointBase}
        modelName={selectedModel?.name || preset.name || 'local-model'}
        apiKey={preset.apiKey || ''}
        onClose={() => setGuideOpen(false)}
      />
    </div>
  );
}
