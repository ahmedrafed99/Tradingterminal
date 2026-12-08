/**
 * How many open positions and working orders each account other than the selected one has,
 * so switching away never hides them. All are checked once; after that only the ones
 * that had something and the one just left.
 */
import { useEffect, useRef, useState } from 'react';
import { orderService } from '../services/orderService';
import { positionService } from '../services/positionService';
import { useStore } from '../store/useStore';
import type { OpenExposure } from '../utils/openExposure';

const RECHECK_MS = 30_000;

async function readExposure(accountId: string): Promise<OpenExposure> {
  const [positions, orders] = await Promise.all([
    positionService.searchOpenPositions(accountId),
    orderService.searchOpenOrders(accountId),
  ]);
  return { positions: positions.filter((p) => p.size > 0).length, orders: orders.length };
}

export function useOpenElsewhere(): Map<string, OpenExposure> {
  const accountKey = useStore((s) => s.accounts.map((a) => a.id).join('|'));
  const activeId = useStore((s) => s.activeAccountId);
  const [open, setOpen] = useState<Map<string, OpenExposure>>(new Map());
  const checked = useRef(new Set<string>());
  const previous = useRef(activeId);

  useEffect(() => {
    let cancelled = false;
    const ids = accountKey ? accountKey.split('|') : [];

    const check = async (targets: string[]) => {
      for (const id of targets) {
        // A failed read keeps what we knew
        const result = await readExposure(id).catch(() => null);
        if (cancelled) return;
        if (result == null) continue;
        checked.current.add(id);
        setOpen((prev) => {
          const known = prev.get(id) ?? { positions: 0, orders: 0 };
          if (known.positions === result.positions && known.orders === result.orders) return prev;
          const next = new Map(prev);
          if (result.positions || result.orders) next.set(id, result); else next.delete(id);
          return next;
        });
      }
    };

    const left = previous.current;
    previous.current = activeId;
    void check(ids.filter((id) => id !== activeId && (!checked.current.has(id) || id === left)));

    const timer = setInterval(() => {
      setOpen((current) => {
        void check([...current.keys()].filter((id) => id !== activeId && ids.includes(id)));
        return current;
      });
    }, RECHECK_MS);
    return () => { cancelled = true; clearInterval(timer); };
  }, [accountKey, activeId]);

  return new Map([...open].filter(([id]) => id !== activeId && accountKey.split('|').includes(id)));
}
