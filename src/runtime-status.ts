import type { ServerState } from './types';
export function serviceStatus(state: ServerState) {
  if (state.status === 'ready' && state.health?.status === 'degraded') return { className: 'degraded', label: '服务无响应' };
  const labels = { stopped: '未运行', starting: '启动中', ready: '运行中', failed: '运行失败' };
  return { className: state.status, label: labels[state.status] };
}
