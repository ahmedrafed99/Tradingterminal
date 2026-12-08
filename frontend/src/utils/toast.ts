import { useStore } from '../store/useStore';

/** Auto-close time per kind in ms. Errors stay until closed. */
const DEFAULT_DURATIONS = {
  error: null,
  warning: 6000,
  success: 3000,
  info: 4000,
} as const;

/** What the toast's copy button puts on the clipboard. */
export function toastText({ title, detail }: { title: string; detail?: string }): string {
  return detail ? `${title}\n${detail}` : title;
}

/**
 * Show a toast notification from anywhere (React components or plain services).
 * Pass `duration: null` for toasts that require manual dismissal.
 */
export function showToast(
  kind: 'error' | 'warning' | 'success' | 'info',
  title: string,
  detail?: string,
  duration?: number | null,
) {
  useStore.getState().addToast({
    kind,
    title,
    detail,
    duration: duration !== undefined ? duration : DEFAULT_DURATIONS[kind],
  });
}

/** Extract a user-friendly message from an unknown error value. */
export function errorMessage(err: unknown): string {
  if (err instanceof Error) return err.message;
  if (typeof err === 'string') return err;
  return 'Unknown error';
}
