import { useEffect, useRef, useState } from 'react';
import type { Engine, Model } from './types';
import UiIcon from './UiIcon';
import { toastStore } from './toast-store';

const quantTypes = ['Q4_K_M', 'Q4_K_S', 'Q5_K_M', 'Q5_K_S', 'Q6_K', 'Q8_0', 'IQ4_XS', 'IQ4_NL', 'IQ3_M', 'Q3_K_M'];

export default function ModelToolsModal({
  open,
  engines,
  models,
  onClose,
  onCompleted,
  onUseOutput,
}: {
  open: boolean;
  engines: Engine[];
  models: Model[];
  onClose: () => void;
  onCompleted: () => void;
  onUseOutput?: (outputFile: string) => void;
}) {
  const [mode, setMode] = useState<'quantize' | 'merge'>('quantize');
  const [engineId, setEngineId] = useState(() => engines.find((e) => e.valid)?.id || engines[0]?.id || '');
  const [sourceFile, setSourceFile] = useState('');
  const [quantType, setQuantType] = useState('Q4_K_M');
  const [running, setRunning] = useState(false);
  const [logs, setLogs] = useState('');
  const [error, setError] = useState('');
  const [lastOutput, setLastOutput] = useState('');
  const logRef = useRef<HTMLPreElement>(null);

  const primaryModels = models.filter((m) => (m.kind || 'model') === 'model');
  const shardModels = primaryModels.filter((m) => (m.shardCount || 0) > 1);
  const selectableModels = mode === 'merge' ? shardModels : primaryModels;

  useEffect(() => {
    if (!engineId && engines[0]) setEngineId(engines.find((e) => e.valid)?.id || engines[0].id);
  }, [engines, engineId]);

  useEffect(() => {
    if (!open || typeof window.llama?.onModelToolLog !== 'function') return;
    return window.llama.onModelToolLog((chunk) => {
      setLogs((prev) => (prev + chunk).slice(-24000));
    });
  }, [open]);

  useEffect(() => {
    const el = logRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [logs]);

  if (!open) return null;

  const runTool = async () => {
    if (!engineId || !sourceFile) {
      setError('请选择有效的 llama.cpp 引擎与源模型文件。');
      return;
    }
    setRunning(true);
    setError('');
    setLogs('');
    setLastOutput('');
    try {
      const res =
        mode === 'quantize'
          ? await window.llama?.quantizeModel?.({ engineId, sourceFile, quantType })
          : await window.llama?.mergeModelShards?.({ engineId, sourceFile });
      if (res?.outputFile) {
        setLastOutput(res.outputFile);
        toastStore.push(`处理完成：${res.outputFile.split(/[\\/]/).pop()}`, 'success');
        onCompleted();
      }
    } catch (err) {
      setError(String(err));
    } finally {
      setRunning(false);
    }
  };

  const cancel = async () => {
    await window.llama?.cancelModelTool?.();
    setRunning(false);
    toastStore.push('已中止模型工具任务。', 'info');
  };

  return (
    <div className="s-model-modal" role="dialog" aria-modal="true" aria-label="GGUF 本地模型工具箱">
      <section className="s-downloader">
        <header>
          <div>
            <h2>GGUF 模型工具箱</h2>
            <p>调用引擎自带的 llama-quantize / llama-gguf-split 进行本地量化与分片合并</p>
          </div>
          <div className="s-downloader-head-actions">
            <div className="s-mode-switch" role="tablist" aria-label="工具模式">
              <button type="button" className={mode === 'quantize' ? 'active' : ''} onClick={() => { setMode('quantize'); setSourceFile(''); }}>
                本地量化
              </button>
              <button type="button" className={mode === 'merge' ? 'active' : ''} onClick={() => { setMode('merge'); setSourceFile(''); }}>
                分片合并 ({shardModels.length})
              </button>
            </div>
            <button type="button" className="s-close" aria-label="关闭工具箱" onClick={onClose}>
              <UiIcon name="close" size={18} />
            </button>
          </div>
        </header>

        <div className="s-grid-2">
          <label className="s-field">
            <span className="s-field-label"><span>工具引擎</span></span>
            <select value={engineId} onChange={(e) => setEngineId(e.target.value)} disabled={running}>
              {!engines.length && <option value="">请先在设置中添加引擎</option>}
              {engines.map((e) => (
                <option key={e.id} value={e.id}>{e.name}</option>
              ))}
            </select>
          </label>
          {mode === 'quantize' ? (
            <label className="s-field">
              <span className="s-field-label"><span>目标量化格式</span></span>
              <select value={quantType} onChange={(e) => setQuantType(e.target.value)} disabled={running}>
                {quantTypes.map((q) => (
                  <option key={q} value={q}>{q}</option>
                ))}
              </select>
            </label>
          ) : (
            <div className="s-field">
              <span className="s-field-label"><span>输出说明</span></span>
              <input type="text" readOnly value="自动在同目录生成 *-merged.gguf 单文件" />
            </div>
          )}
        </div>

        <label className="s-field">
          <span className="s-field-label"><span>{mode === 'quantize' ? '源模型（推荐 F16 / BF16 / Q8_0）' : '待合并的分片模型'}</span></span>
          <select value={sourceFile} onChange={(e) => setSourceFile(e.target.value)} disabled={running}>
            <option value="">{selectableModels.length ? '选择源模型…' : '暂无符合条件的模型'}</option>
            {selectableModels.map((m) => (
              <option key={m.path} value={m.path}>
                {m.name} {m.quantization ? `(${m.quantization})` : ''}
              </option>
            ))}
          </select>
        </label>

        {error && <div className="s-command-error">{error}</div>}

        <div className="s-settings-buttons">
          {running ? (
            <button type="button" className="danger" onClick={() => void cancel()}>
              <UiIcon name="stop" size={14} />
              中止任务
            </button>
          ) : (
            <button type="button" className="primary" disabled={!engineId || !sourceFile} onClick={() => void runTool()}>
              <UiIcon name="play" size={14} />
              {mode === 'quantize' ? `开始量化 (${quantType})` : '开始合并分片'}
            </button>
          )}
        </div>

        {lastOutput && (
          <div className="s-storage-notice" role="status">
            <UiIcon name="check" size={14} />
            <span style={{ flex: 1 }}>已生成：{lastOutput.split(/[\\/]/).pop()}</span>
            {onUseOutput && (
              <button
                type="button"
                className="primary"
                onClick={() => {
                  onUseOutput(lastOutput);
                  onClose();
                }}
              >
                设为主模型
              </button>
            )}
          </div>
        )}

        {logs && (
          <pre ref={logRef} className="s-update-notes">
            {logs}
          </pre>
        )}
      </section>
    </div>
  );
}
