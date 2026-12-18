import { memo, useSyncExternalStore } from 'react';
import { runtimeLogs } from './runtime-log-store';
function level(line: string) {
  if (/\b(error|fatal|fail(?:ed|ure)?)\b|\[err\]|^\S+\s+E\s/i.test(line)) return 'error';
  if (/\b(warn(?:ing)?)\b|\[wrn\]|^\S+\s+W\s/i.test(line)) return 'warning';
  if (/\b(ready|listening|loaded|success)\b/i.test(line)) return 'success';
  if (/\b(debug|trace)\b|^\S+\s+D\s/i.test(line)) return 'debug';
  return 'info';
}
export default memo(function RuntimeLogs({ fallback }: { fallback?: string }) {
  const logs = useSyncExternalStore(runtimeLogs.subscribe, runtimeLogs.getSnapshot);
  const lines = (logs || fallback || '等待服务输出…').split(/\r?\n/);
  return <pre>{lines.map((line, index) => <span className={`s-log ${level(line)}`} key={index}>{line}{index < lines.length - 1 ? '\n' : ''}</span>)}</pre>;
});
