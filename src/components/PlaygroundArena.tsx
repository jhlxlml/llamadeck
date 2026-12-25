import MarkdownView from '../MarkdownView';
import UiIcon from '../UiIcon';

type ArenaResult = {
  id: string;
  content: string;
  error?: string;
  metrics?: { ttftMs: number; elapsedMs: number; completionTokens: number; tps: number };
};

export type ArenaOption = { key: string; label: string; instanceId?: string; model?: string };

export default function PlaygroundArena({
  options,
  targetA,
  setTargetA,
  targetB,
  setTargetB,
  tempA,
  setTempA,
  tempB,
  setTempB,
  resA,
  resB,
  prompt,
  setPrompt,
  running,
  onRun,
  onAbort,
  onCopyReply,
}: {
  options: ArenaOption[];
  targetA: string;
  setTargetA: (v: string) => void;
  targetB: string;
  setTargetB: (v: string) => void;
  tempA: number;
  setTempA: (v: number) => void;
  tempB: number;
  setTempB: (v: number) => void;
  resA: ArenaResult;
  resB: ArenaResult;
  prompt: string;
  setPrompt: (v: string) => void;
  running: boolean;
  onRun: () => void;
  onAbort: () => void;
  onCopyReply: (text: string) => void;
}) {
  return (
    <div className="s-arena">
      <div className="s-arena-grid">
        {[
          { label: '模型 A', target: targetA, setTarget: setTargetA, temp: tempA, setTemp: setTempA, res: resA, other: resB },
          { label: '模型 B', target: targetB, setTarget: setTargetB, temp: tempB, setTemp: setTempB, res: resB, other: resA },
        ].map((pane) => {
          const faster = pane.res.metrics && pane.other.metrics && pane.res.metrics.tps > pane.other.metrics.tps;
          return (
            <div key={pane.label} className={`s-arena-col ${faster ? 'winner' : ''}`}>
              <div className="s-arena-col-head">
                <strong>{pane.label}</strong>
                <select value={pane.target} onChange={(e) => pane.setTarget(e.target.value)} aria-label={pane.label}>
                  {options.map((opt) => (
                    <option key={opt.key} value={opt.key}>{opt.label}</option>
                  ))}
                </select>
                <label className="s-chat-param" title="温度">
                  <span>T</span>
                  <input
                    type="number"
                    step="0.1"
                    min="0"
                    max="2"
                    value={pane.temp}
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      if (Number.isFinite(v)) pane.setTemp(v);
                    }}
                  />
                </label>
                {pane.res.content && (
                  <button
                    type="button"
                    className="s-icon-btn-sm"
                    title={`复制${pane.label}结果`}
                    aria-label={`复制${pane.label}结果`}
                    onClick={() => onCopyReply(pane.res.content)}
                  >
                    <UiIcon name="copy" size={13} />
                  </button>
                )}
              </div>
              <div className="s-arena-body">
                {pane.res.content ? (
                  <MarkdownView text={pane.res.content} />
                ) : (
                  <span className="s-arena-placeholder">{running ? '生成中…' : '输入下方提示词开始并行对比'}</span>
                )}
                {pane.res.error && <p className="s-command-error">{pane.res.error}</p>}
              </div>
              {pane.res.metrics && (
                <div className="s-chat-metrics">
                  <span className={`s-metric-pill ${pane.res.metrics.ttftMs < 400 ? 'cool' : pane.res.metrics.ttftMs < 1500 ? 'warm' : 'hot'}`}>
                    TTFT {pane.res.metrics.ttftMs} ms
                  </span>
                  <span className="s-metric-pill accent">{pane.res.metrics.tps} tok/s</span>
                  {faster && <span className="s-metric-pill cool">更快</span>}
                </div>
              )}
            </div>
          );
        })}
      </div>
      <div className="s-chat-composer">
        <textarea
          rows={2}
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          placeholder="输入同一条 Prompt 同时发给模型 A 与模型 B 对比效果与速度（Enter 发送）"
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              onRun();
            }
          }}
        />
        {running ? (
          <button type="button" className="danger" onClick={onAbort}>
            <UiIcon name="stop" size={14} />
            停止
          </button>
        ) : (
          <button type="button" className="primary" disabled={!prompt.trim()} onClick={onRun}>
            <UiIcon name="send" size={14} />
            并行对比
          </button>
        )}
      </div>
    </div>
  );
}
