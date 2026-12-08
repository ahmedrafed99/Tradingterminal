import { useEffect } from 'react';
import { useStore } from '../store/useStore';
import { selectAwaitingBroker, selectShellPart, type ShellPart } from '../store/slices/shellSlice';
import { useBrokerTrading } from './useTradingAvailable';
import { useAlertsAvailable } from './useAlertsAvailable';
import { useLayoutTemplatesAvailable } from './useLayoutTemplatesAvailable';

export function useShellPart(part: ShellPart, live: boolean): boolean {
  return useStore((s) => selectShellPart(s, part, live));
}

export function useAwaitingBroker(): boolean {
  return useStore(selectAwaitingBroker);
}

/** Mounted once: ends the restore phase when `settled`, then remembers what is on screen. */
export function useShellMemory(settled: boolean): void {
  const restoring = useStore((s) => s.restoringSession);
  const topBar = useStore((s) => s.connected);
  const trading = useBrokerTrading();
  const alerts = useAlertsAvailable();
  const layouts = useLayoutTemplatesAvailable();

  useEffect(() => {
    if (settled) useStore.getState().endSessionRestore();
  }, [settled]);

  useEffect(() => {
    if (!restoring) useStore.getState().setShellParts({ topBar, trading, alerts, layouts });
  }, [restoring, topBar, trading, alerts, layouts]);
}
