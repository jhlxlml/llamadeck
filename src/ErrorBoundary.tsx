import { Component, type ReactNode } from 'react';
import UiIcon from './UiIcon';

export default class ErrorBoundary extends Component<{ children: ReactNode }, { error: string }> {
  state = { error: '' };
  static getDerivedStateFromError(error: Error) { return { error: error.message }; }
  render() {
    if (!this.state.error) return this.props.children;
    let theme = 'light', color = 'violet';
    try { theme = localStorage.getItem('llamadesk-theme') === 'dark' ? 'dark' : 'light'; color = localStorage.getItem('llamadesk-theme-color') || 'violet'; } catch {}
    return <main className={`simple-app s-fatal-page ${theme} theme-${color}`}><section className="s-card s-fatal" role="alert">
      <UiIcon name="info" size={28} /><h1>界面发生错误</h1><p>{this.state.error}</p>
      <p>本地配置未被清除。可重新加载界面恢复。</p>
      <button className="primary" onClick={() => location.reload()}><UiIcon name="refresh" />重新加载</button>
    </section></main>;
  }
}
