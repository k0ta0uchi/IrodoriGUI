export type ToastType = 'success' | 'error' | 'info' | 'warn';

export interface ToastMessage {
  id: string;
  type: ToastType;
  message: string;
  duration?: number;
}

type ToastListener = (toast: ToastMessage) => void;
const listeners: Set<ToastListener> = new Set();

export function subscribeToast(listener: ToastListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function showToast(message: string, type: ToastType = 'info', duration: number = 3500): void {
  const toast: ToastMessage = {
    id: 'toast_' + Date.now() + '_' + Math.random().toString(36).substring(2, 6),
    type,
    message,
    duration,
  };
  listeners.forEach((fn) => fn(toast));
}
