import type { PriceAlert, AlertRepeat } from '../../services/alertService';

export interface AlertsSlice {
  /** The caller's server-side price alerts (kept live by useAlertsSync). */
  alerts: PriceAlert[];
  /** Repeat mode used by "Create alert" in the chart menu (last choice, persisted). */
  alertRepeat: AlertRepeat;
  setAlerts: (alerts: PriceAlert[]) => void;
  upsertAlert: (alert: PriceAlert) => void;
  removeAlert: (id: string) => void;
  setAlertRepeat: (repeat: AlertRepeat) => void;
}

type Set = {
  (partial: Partial<AlertsSlice>): void;
  (fn: (s: AlertsSlice) => Partial<AlertsSlice>): void;
};

export const createAlertsSlice = (set: Set): AlertsSlice => ({
  alerts: [],
  alertRepeat: 'once',
  setAlerts: (alerts) => set({ alerts }),
  upsertAlert: (alert) =>
    set((s) => {
      const idx = s.alerts.findIndex((a) => a.id === alert.id);
      if (idx === -1) return { alerts: [...s.alerts, alert] };
      // Ignore stale copies (e.g. a REST reply arriving after a newer SSE update)
      if (s.alerts[idx].updatedAt > alert.updatedAt) return {};
      const next = [...s.alerts];
      next[idx] = alert;
      return { alerts: next };
    }),
  removeAlert: (id) => set((s) => ({ alerts: s.alerts.filter((a) => a.id !== id) })),
  setAlertRepeat: (alertRepeat) => set({ alertRepeat }),
});
