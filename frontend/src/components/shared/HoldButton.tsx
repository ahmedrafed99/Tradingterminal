import { useEffect, useRef, useState, type ComponentProps } from 'react';
import { Button } from './Button';

type HoldButtonProps = Omit<ComponentProps<typeof Button>, 'onClick'> & {
  onHold: () => void;
  holdMs?: number;
};

/** A button that only acts after being pressed and held, for actions a stray click must not trigger. */
export function HoldButton({ onHold, holdMs = 1000, children, style, className = '', ...props }: HoldButtonProps) {
  const [holding, setHolding] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  function start() {
    clearTimeout(timer.current);
    setHolding(true);
    timer.current = setTimeout(() => { setHolding(false); onHold(); }, holdMs);
  }

  function cancel() {
    clearTimeout(timer.current);
    setHolding(false);
  }

  useEffect(() => () => clearTimeout(timer.current), []);

  const isHoldKey = (key: string) => key === ' ' || key === 'Enter';

  return (
    <Button
      {...props}
      className={`relative overflow-hidden select-none touch-none cursor-pointer ${className}`}
      style={style}
      onPointerDown={(e) => { if (e.button === 0) start(); }}
      onPointerUp={cancel}
      onPointerLeave={cancel}
      onPointerCancel={cancel}
      onKeyDown={(e) => { if (isHoldKey(e.key)) { e.preventDefault(); if (!e.repeat) start(); } }}
      onKeyUp={(e) => { if (isHoldKey(e.key)) cancel(); }}
      onBlur={cancel}
    >
      <span
        aria-hidden
        className="absolute inset-y-0 left-0 pointer-events-none"
        style={{
          width: holding ? '100%' : 0,
          transition: holding ? `width ${holdMs}ms linear` : 'none',
          background: 'color-mix(in srgb, var(--color-warning) 55%, transparent)',
        }}
      />
      <span className="relative inline-flex items-center gap-2">{children}</span>
    </Button>
  );
}
