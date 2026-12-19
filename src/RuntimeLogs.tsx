import { memo, useEffect, useMemo, useRef, useSyncExternalStore } from 'react';
import { runtimeLogs } from './runtime-log-store';

export type LogLevelFilter = 'all' | 'warn' | 'error';

function level(line: string) {
  if (/\b(error|fatal|fail(?:ed|ure)?)\b|\[err\]|^\S+\s+E\s/i.test(line)) return 'error';
  if (/\b(warn(?:ing)?)\b|\[wrn\]|^\S+\s+W\s/i.test(line)) return 'warning';
  if (/\b(ready|listening|loaded|success)\b/i.test(line)) return 'success';
  if (/\b(debug|trace)\b|^\S+\s+D\s/i.test(line)) return 'debug';
  return 'info';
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

  const lines = useMemo(() => {
    const raw = (logs || fallback || '等待服务输出…').split(/\r?\n/);
    const q = keyword.trim().toLowerCase();
    return raw
      .map((text) => ({ text, kind: level(text) }))
      .filter(({ text, kind }) => {
        if (filter === 'error' && kind !== 'error') return false;
        if (filter === 'warn' && kind !== 'error' && kind !== 'warning') return false;
        if (q && !text.toLowerCase().includes(q)) return false;
        return true;
      });
  }, [logs, fallback, filter, keyword]);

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
            {text}
            {index < lines.length - 1 ? '\n' : ''}
          </span>
        ))
      ) : (
        <span className="s-log debug">当前筛选条件下没有匹配的日志。</span>
      )}
    </pre>
  );
});
