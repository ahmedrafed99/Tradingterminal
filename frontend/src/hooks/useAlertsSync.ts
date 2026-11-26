import { useEffect } from 'react';
import { useStore } from '../store/useStore';
import { alertService } from '../services/alertService';
import { alertNotifier } from '../services/alertNotifier';
import { useAlertsAvailable } from './useAlertsAvailable';

/**
 * Keeps store.alerts in sync with the server alert engine over SSE.
 * Signed-in accounts only; reconnects when the user changes (alerts are per account).
 */
export function useAlertsSync(): void {
  const available = useAlertsAvailable();
  const userId = useStore((s) => s.user?.id ?? null);

  useEffect(() => {
    const { setAlerts, upsertAlert, removeAlert } = useStore.getState();
    setAlerts([]);
    if (!available) return;
    const es = alertService.subscribe({
      onSnapshot: setAlerts,
      onUpdated: upsertAlert,
      onDeleted: removeAlert,
      onFired: (event) => {
        upsertAlert(event.alert);
        alertNotifier.notify(event); // toast + optional sound + optional desktop notification
      },
    });
    return () => es.close();
  }, [available, userId]);
}
