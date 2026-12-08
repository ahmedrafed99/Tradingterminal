import { useCallback, useEffect, useRef, useState } from 'react';
import { useStore } from '../store/useStore';
import type { ToastItem } from '../store/useStore';
import { RADIUS, Z, SHADOW } from '../constants/layout';
import { toastText } from '../utils/toast';
import { useFlash } from '../hooks/useFlash';
import { Button } from './shared/Button';
import { CheckIcon } from './icons/CheckIcon';
import { CopyIcon } from './icons/CopyIcon';
import { XIcon } from './icons/XIcon';

const EXIT_MS = 150;

const KIND_STYLE: Record<ToastItem['kind'], { color: string; icon: React.ReactNode }> = {
  success: { color: 'var(--color-buy)', icon: <path d="M3 8.5l3.2 3L13 4.5" /> },
  error: {
    color: 'var(--color-sell)',
    icon: <><circle cx="8" cy="8" r="6.2" /><path d="M5.8 5.8l4.4 4.4M10.2 5.8l-4.4 4.4" /></>,
  },
  warning: {
    color: 'var(--color-warning)',
    icon: <><path d="M8 2.2L14.5 13.5h-13z" /><path d="M8 6.5v3M8 11.5v.1" /></>,
  },
  info: {
    color: 'var(--color-text-medium)',
    icon: <><circle cx="8" cy="8" r="6.2" /><path d="M8 7.3v4M8 4.8v.1" /></>,
  },
};

function ActionButton({ title, onClick, children }: { title: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <Button
      title={title}
      aria-label={title}
      onClick={onClick}
      className="cursor-pointer"
      style={{ width: 22, height: 22, padding: 0, border: 'none' }}
    >
      {children}
    </Button>
  );
}

function ToastEntry({ toast, onDismiss }: { toast: ToastItem; onDismiss: (id: string) => void }) {
  const [exiting, setExiting] = useState(false);
  const [paused, setPaused] = useState(false);
  const [copied, flashCopied] = useFlash();
  const remainingRef = useRef<number | null>(null);
  const { color, icon } = KIND_STYLE[toast.kind];

  // Countdown to auto-close. Hovering stops it; leaving resumes with the time left.
  useEffect(() => {
    if (toast.duration === null || paused) return;
    const startedAt = Date.now();
    const remaining = remainingRef.current ?? toast.duration - (startedAt - toast.createdAt);
    const timer = setTimeout(() => setExiting(true), Math.max(0, remaining));
    return () => {
      clearTimeout(timer);
      remainingRef.current = remaining - (Date.now() - startedAt);
    };
  }, [toast, paused]);

  useEffect(() => {
    if (!exiting) return;
    const timer = setTimeout(() => onDismiss(toast.id), EXIT_MS);
    return () => clearTimeout(timer);
  }, [exiting, onDismiss, toast.id]);

  const copy = useCallback(() => {
    navigator.clipboard?.writeText(toastText(toast)).then(flashCopied, () => {});
  }, [toast, flashCopied]);

  return (
    <div
      className={exiting ? 'animate-toast-out' : 'animate-toast-in'}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      style={{
        position: 'relative',
        overflow: 'hidden',
        background: 'var(--color-surface)',
        border: '1px solid var(--color-border)',
        borderRadius: RADIUS.XL,
        boxShadow: SHADOW.XL,
        padding: '11px 8px 11px 12px',
        display: 'flex',
        gap: 10,
        pointerEvents: 'auto',
      }}
    >
      <div
        className="flex items-center justify-center shrink-0 rounded-full"
        style={{ width: 28, height: 28, color, background: `color-mix(in srgb, ${color} 14%, transparent)` }}
      >
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
          {icon}
        </svg>
      </div>
      <div className="flex flex-col justify-center" style={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>
        <div className="text-xs font-semibold text-(--color-text-bright)">{toast.title}</div>
        {toast.detail && (
          <div
            className="text-[11px] text-(--color-text-muted)"
            style={{
              marginTop: 2,
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              display: '-webkit-box',
              WebkitLineClamp: 3,
              WebkitBoxOrient: 'vertical',
            }}
          >
            {toast.detail}
          </div>
        )}
      </div>
      <div className="flex shrink-0 self-start" style={{ gap: 2 }}>
        <ActionButton title={copied ? 'Copied' : 'Copy message'} onClick={copy}>
          {copied ? <CheckIcon size={13} className="text-(--color-buy)" /> : <CopyIcon size={13} />}
        </ActionButton>
        <ActionButton title="Close" onClick={() => setExiting(true)}>
          <XIcon size={10} />
        </ActionButton>
      </div>
      {toast.duration !== null && (
        <div
          className="toast-countdown"
          style={{
            background: color,
            animationDuration: `${toast.duration}ms`,
            animationPlayState: paused ? 'paused' : 'running',
          }}
        />
      )}
    </div>
  );
}

export function ToastContainer() {
  const toasts = useStore((s) => s.toasts);
  const dismissToast = useStore((s) => s.dismissToast);

  if (toasts.length === 0) return null;

  return (
    <div
      className="fixed"
      style={{ bottom: 16, right: 16, width: 320, pointerEvents: 'none', zIndex: Z.TOAST }}
    >
      <div className="flex flex-col" style={{ gap: 8 }}>
        {toasts.map((t) => (
          <ToastEntry key={t.id} toast={t} onDismiss={dismissToast} />
        ))}
      </div>
    </div>
  );
}
