import { memo, useEffect, useMemo, useRef, useSyncExternalStore, type ReactNode } from 'react';
import { runtimeLogs } from './runtime-log-store';

export type LogLevelFilter = 'all' | 'warn' | 'error';

export function logLineLevel(line: string) {
  if (/\b(error|fatal|fail(?:ed|ure)?)\b|\[err\]|^\S+\s+E\s/i.test(line)) return 'error';
  if (/\b(warn(?:ing)?)\b|\[wrn\]|^\S+\s+W\s/i.test(line)) return 'warning';
  if (/\b(ready|listening|loaded|success)\b/i.test(line)) return 'success';
  if (/\b(debug|trace)\b|^\S+\s+D\s/i.test(line)) return 'debug';
  return 'info';
}

function highlightMatch(text: string, query: string): ReactNode {
  if (!query) return text;
  const escaped = query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const parts = text.split(new RegExp(`(${escaped})`, 'gi'));
  return parts.map((part, idx) =>
    part.toLowerCase() === query.toLowerCase() ? (
      <mark key={idx} className="s-log-mark">{part}</mark>
    ) : (
      part
    ),
  );
}

export default memo(function RuntimeLogs({
  fallback,
  filter = 'all',
  keyword = '',
}: {
  fallback?: string;
  filter?: LogLevelFilter;
  keyword?: string;
}) {
  const logs = useSyncExternalStore(runtimeLogs.subscribe, runtimeLogs.getSnapshot, runtimeLogs.getSnapshot);
  const preRef = useRef<HTMLPreElement>(null);
  const pinnedRef = useRef(true);
  const q = keyword.trim();

  const lines = useMemo(() => {
    const raw = (logs || fallback || '等待服务输出…').split(/\r?\n/);
    const qLower = q.toLowerCase();
    return raw
      .map((text) => ({ text, kind: logLineLevel(text) }))
      .filter(({ text, kind }) => {
        if (filter === 'error' && kind !== 'error') return false;
        if (filter === 'warn' && kind !== 'error' && kind !== 'warning') return false;
        if (qLower && !text.toLowerCase().includes(qLower)) return false;
        return true;
      });
  }, [logs, fallback, filter, q]);

  useEffect(() => {
    const node = preRef.current;
    if (node && pinnedRef.current) {
      node.scrollTop = node.scrollHeight;
    }
  }, [lines]);

  const onScroll = () => {
    const node = preRef.current;
    if (!node) return;
    pinnedRef.current = node.scrollHeight - node.scrollTop - node.clientHeight < 36;
  };

  return (
    <pre ref={preRef} onScroll={onScroll}>
      {lines.length ? (
        lines.map(({ text, kind }, index) => (
          <span className={`s-log ${kind}`} key={index}>
            {q ? highlightMatch(text, q) : text}
            {index < lines.length - 1 ? '\n' : ''}
          </span>
        ))
      ) : (
        <span className="s-log debug">当前筛选条件下没有匹配的日志。</span>
      )}
    </pre>
  );
});
