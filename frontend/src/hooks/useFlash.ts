import { useCallback, useEffect, useRef, useState } from 'react';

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
