import { useCallback, useEffect, useReducer } from 'react';
import { marketDataService, type Contract } from '../services/marketDataService';

/**
 * Contract details for table rows that only hold a contract id (symbol name, logo).
 * Missing ones are looked up and the caller re-renders as they arrive.
 */
export function useContracts(contractIds: string[]): (contractId: string) => Contract | null {
  const [version, bump] = useReducer((x: number) => x + 1, 0);
  const pending = [...new Set(contractIds.map(String))]
    .filter((id) => !marketDataService.peekContract(id))
    .join(',');

  useEffect(() => {
    if (!pending) return;
    let cancelled = false;
    for (const id of pending.split(',')) {
      marketDataService.findContract(id)
        .then((found) => { if (found && !cancelled) bump(); })
        .catch(() => { /* non-fatal — the row keeps its fallback label */ });
    }
    return () => { cancelled = true; };
  }, [pending]);

  return useCallback(
    (contractId: string) => marketDataService.peekContract(String(contractId)),
    // version: a new function identity once a contract arrives, so memoised sorts update
    [version],
  );
}
