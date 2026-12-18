import { useSyncExternalStore } from 'react';
import { toastStore } from './toast-store';
import UiIcon from './UiIcon';

export default function ToastContainer() {
  const toasts = useSyncExternalStore(toastStore.subscribe, toastStore.getSnapshot);
  if (!toasts.length) return null;

  return (
    <div className="s-toast-stack" aria-live="polite" aria-atomic="false">
      {toasts.map((item) => (
        <div key={item.id} className={`s-toast ${item.kind}`} role={item.kind === 'error' ? 'alert' : 'status'}>
          <UiIcon name={item.kind === 'error' || item.kind === 'warning' ? 'alert' : item.kind === 'success' ? 'check' : 'info'} size={15} />
          <span className="s-toast-message">{item.message}</span>
          <button
            type="button"
            className="s-close"
            aria-label="关闭提示"
            title="关闭提示"
            onClick={() => toastStore.dismiss(item.id)}
          >
            <UiIcon name="close" size={14} />
          </button>
        </div>
      ))}
    </div>
  );
}
