export type ConfirmRequest = {
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
};

type ActiveConfirm = ConfirmRequest & { resolve: (value: boolean) => void };

let current: ActiveConfirm | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((listener) => listener());

export const confirmStore = {
  getSnapshot: () => current,
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
  resolve(accepted: boolean) {
    const active = current;
    current = null;
    emit();
    active?.resolve(accepted);
  },
};

export function confirmDialog(request: ConfirmRequest): Promise<boolean> {
  if (current) {
    current.resolve(false);
  }
  return new Promise<boolean>((resolve) => {
    current = { ...request, resolve };
    emit();
  });
}
