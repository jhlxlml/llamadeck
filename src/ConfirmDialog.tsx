import { useEffect, useRef, useSyncExternalStore } from 'react';
import { confirmStore } from './confirm-dialog';

export default function ConfirmDialog() {
  const active = useSyncExternalStore(confirmStore.subscribe, confirmStore.getSnapshot);
  const cancelRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!active) return;
    const previous = document.activeElement as HTMLElement | null;
    cancelRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        confirmStore.resolve(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      previous?.focus();
    };
  }, [active]);

  if (!active) return null;

  return (
    <div
      className="s-model-modal s-confirm-modal"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="s-confirm-title"
      aria-describedby="s-confirm-message"
      onClick={(event) => {
        if (event.target === event.currentTarget) confirmStore.resolve(false);
      }}
    >
      <section>
        <h2 id="s-confirm-title">{active.title}</h2>
        <p id="s-confirm-message">{active.message}</p>
        <div className="s-confirm-actions">
          <button type="button" ref={cancelRef} onClick={() => confirmStore.resolve(false)}>
            {active.cancelLabel || '取消'}
          </button>
          <button
            type="button"
            className={active.danger ? 'danger' : 'primary'}
            onClick={() => confirmStore.resolve(true)}
          >
            {active.confirmLabel || '确定'}
          </button>
        </div>
      </section>
    </div>
  );
}
