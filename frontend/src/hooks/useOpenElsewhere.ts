/**
 * Which accounts other than the selected one have open positions or working orders,
 * so switching away never hides them. All are checked once; after that only the ones
 * that had something and the one just left.
 */
import { useEffect, useRef, useState } from 'react';
import { orderService } from '../services/orderService';
import { positionService } from '../services/positionService';
import { useStore } from '../store/useStore';

const RECHECK_MS = 30_000;

async function hasOpen(accountId: string): Promise<boolean> {
  const [positions, orders] = await Promise.all([
    positionService.searchOpenPositions(accountId),
    orderService.searchOpenOrders(accountId),
  ]);
  return positions.some((p) => p.size > 0) || orders.length > 0;
}

export function useOpenElsewhere(): Set<string> {
  const accountKey = useStore((s) => s.accounts.map((a) => a.id).join('|'));
  const activeId = useStore((s) => s.activeAccountId);
  const [open, setOpen] = useState<Set<string>>(new Set());
  const checked = useRef(new Set<string>());
  const previous = useRef(activeId);

  useEffect(() => {
    let cancelled = false;
    const ids = accountKey ? accountKey.split('|') : [];

    const check = async (targets: string[]) => {
      for (const id of targets) {
        // A failed read keeps what we knew
        const result = await hasOpen(id).catch(() => null);
        if (cancelled) return;
        if (result == null) continue;
        checked.current.add(id);
        setOpen((prev) => {
          if (prev.has(id) === result) return prev;
          const next = new Set(prev);
          if (result) next.add(id); else next.delete(id);
          return next;
        });
      }
    };

    const left = previous.current;
    previous.current = activeId;
    void check(ids.filter((id) => id !== activeId && (!checked.current.has(id) || id === left)));

    const timer = setInterval(() => {
      setOpen((current) => {
        void check([...current].filter((id) => id !== activeId && ids.includes(id)));
        return current;
      });
    }, RECHECK_MS);
    return () => { cancelled = true; clearInterval(timer); };
  }, [accountKey, activeId]);

  return new Set([...open].filter((id) => id !== activeId && accountKey.split('|').includes(id)));
}
