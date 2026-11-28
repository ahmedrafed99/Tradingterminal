import { useCallback, useEffect, useRef, useState } from 'react';
import { Button } from '../shared/Button';

const FLASH_MS = 1500;

/** A boolean that turns on when `trigger()` is called and back off after `ms`. */
export function useFlash(ms = FLASH_MS): [boolean, () => void] {
  const [on, setOn] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  const trigger = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    setOn(true);
    timer.current = setTimeout(() => setOn(false), ms);
  }, [ms]);
  return [on, trigger];
}

interface ShareLinkRowProps {
  /** Link to show; null hides the row (it collapses with a slide). */
  url: string | null;
  /** Bumped by the parent to copy + flash "Copied" from outside (e.g. right after sharing). */
  copyRequest: number;
  /** Outer spacing of the box (default fits the layout menu). */
  margin?: string;
}

/** Inline share link (layout menu, share windows): read-only link + Copy button with in-place confirmation. */
export function ShareLinkRow({ url, copyRequest, margin = '2px 16px 8px' }: ShareLinkRowProps) {
  const [copied, flashCopied] = useFlash();
  const inputRef = useRef<HTMLInputElement>(null);

  const copy = useCallback(() => {
    if (!url) return;
    const fallback = () => inputRef.current?.select(); // clipboard blocked → select the link so it can be copied by hand
    if (!navigator.clipboard) { fallback(); return; }
    navigator.clipboard.writeText(url).then(flashCopied, fallback);
  }, [url, flashCopied]);

  useEffect(() => {
    if (copyRequest > 0) copy();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only react to new copy requests
  }, [copyRequest]);

  return (
    <div
      className="grid transition-[grid-template-rows] duration-200 ease-out"
      style={{ gridTemplateRows: url ? '1fr' : '0fr' }}
    >
      <div className="overflow-hidden">
        <div
          className="flex items-center overflow-hidden rounded-md border border-(--color-border) bg-(--color-input)"
          style={{ margin, height: 30 }}
        >
          <input
            ref={inputRef}
            readOnly
            value={url ?? ''}
            tabIndex={url ? 0 : -1}
            onFocus={(e) => e.currentTarget.select()}
            className="flex-1 min-w-0 bg-transparent outline-none text-(--color-text-muted) truncate"
            style={{ padding: '0 8px', fontSize: 12 }}
          />
          <Button
            variant="ghost"
            onClick={copy}
            tabIndex={url ? 0 : -1}
            className={`hover:bg-(--color-hover-soft)! ${copied ? 'text-(--color-buy)!' : 'text-(--color-text)!'}`}
            style={{ border: 'none', borderLeft: '1px solid var(--color-border)', borderRadius: 0, height: '100%', minWidth: 76, padding: '0 10px', fontSize: 12, justifyContent: 'center' }}
          >
            {copied ? 'Copied ✓' : 'Copy'}
          </Button>
        </div>
      </div>
    </div>
  );
}
