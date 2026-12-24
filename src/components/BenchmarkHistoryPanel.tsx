import { useState } from 'react';
import type { BenchmarkRecord } from '../types';
import UiIcon from '../UiIcon';
import { toastStore } from '../toast-store';

export default function BenchmarkHistoryPanel({
  history,
  onClear,
}: {
  history: BenchmarkRecord[];
  onClear: () => void;
}) {
  const [copied, setCopied] = useState(false);
  if (!history.length) return null;
  const rows = history.slice(0, 6);
  const maxTps = Math.max(1, ...rows.map((r) => r.avgTps || 0));

  const copyTable = async () => {
    const lines = [
      '| 时间 | 模型 | 上下文 / GPU | 平均 TTFT | 平均速度 |',
      '| --- | --- | --- | --- | --- |',
      ...history.slice(0, 12).map(
        (r) => `| ${new Date(r.createdAt).toLocaleTimeString()} | ${r.model} | ${r.contextSize} / ${r.gpuLayers} | ${r.avgTtftMs} ms | **${r.avgTps} tok/s** |`,
      ),
    ].join('\n');
    try {
      await navigator.clipboard.writeText(lines);
      setCopied(true);
      toastStore.push('已复制测速对比 Markdown 表格。', 'success');
      window.setTimeout(() => setCopied(false), 1400);
    } catch {
      toastStore.push('复制失败，请检查系统剪贴板权限。', 'error');
    }
  };

  return (
    <div className="s-bench-history">
      <div className="s-bench-history-head">
        <strong>历史测速对比</strong>
        <div className="s-settings-buttons">
          <button type="button" className={copied ? 'is-copied' : ''} onClick={() => void copyTable()}>
            <UiIcon name={copied ? 'check' : 'copy'} size={13} />
            {copied ? '已复制' : '复制对比表'}
          </button>
          <button type="button" onClick={onClear}>
            清空记录
          </button>
        </div>
      </div>
      <div className="s-bench-bars" aria-label="测速对比柱状图">
        {rows.map((row) => (
          <div key={`bar-${row.id}`} className="s-bench-bar-row">
            <span className="s-bench-bar-label" title={`${row.model} (ctx ${row.contextSize}, gpu ${row.gpuLayers})`}>
              {row.model}
            </span>
            <div className="s-bench-bar-track">
              <div
                className="s-bench-bar-fill"
                style={{ width: `${Math.max(4, Math.round(((row.avgTps || 0) / maxTps) * 100))}%` }}
              />
            </div>
            <strong className="s-bench-bar-val">{row.avgTps} tok/s</strong>
            <small className="s-bench-bar-ttft">{row.avgTtftMs}ms</small>
          </div>
        ))}
      </div>
      <div className="s-bench-table-wrap">
        <table className="s-bench-table">
          <thead>
            <tr>
              <th>时间</th>
              <th>模型</th>
              <th>上下文 / GPU</th>
              <th>平均 TTFT</th>
              <th>平均速度</th>
            </tr>
          </thead>
          <tbody>
            {history.slice(0, 12).map((row) => (
              <tr key={row.id}>
                <td>{new Date(row.createdAt).toLocaleTimeString()}</td>
                <td title={row.model}>{row.model}</td>
                <td>{row.contextSize} / {row.gpuLayers}</td>
                <td>{row.avgTtftMs} ms</td>
                <td><strong>{row.avgTps} tok/s</strong></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
