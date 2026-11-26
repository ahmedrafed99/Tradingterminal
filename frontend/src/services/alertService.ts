import api from './api';

// ---------------------------------------------------------------------------
// Types (mirror backend/src/types/alert.ts)
// ---------------------------------------------------------------------------

export type AlertConditionType = 'crosses_above' | 'crosses_below' | 'closes_above' | 'closes_below';
export type AlertRepeat = 'once' | 'every_time';
export type AlertStatus = 'active' | 'paused' | 'triggered' | 'expired';

export interface CreateAlertInput {
  contractId: string;
  contractName?: string;
  conditionType: AlertConditionType;
  triggerPrice: number;
  timeframe: string;
  repeat: AlertRepeat;
  label?: string;
  expiresAt?: string;
}

export type PatchAlertInput = Partial<Omit<CreateAlertInput, 'contractId' | 'repeat'>>;

export interface PriceAlert extends CreateAlertInput {
  id: string;
  userId: number;
  status: AlertStatus;
  createdAt: string;
  updatedAt: string;
  triggerCount: number;
  lastTriggeredAt?: string;
  lastTriggerPrice?: number;
}

export interface AlertFiredEvent {
  alert: PriceAlert;
  price: number;
  firedAt: string;
}

// ---------------------------------------------------------------------------
// API client — same-origin backend (/alerts, proxied in dev)
// ---------------------------------------------------------------------------

export const alertService = {
  async getAll(): Promise<PriceAlert[]> {
    const { data } = await api.get<{ alerts: PriceAlert[] }>('/alerts');
    return data.alerts;
  },

  async create(input: CreateAlertInput): Promise<PriceAlert> {
    const { data } = await api.post<{ alert: PriceAlert }>('/alerts', input);
    return data.alert;
  },

  async update(id: string, patch: PatchAlertInput): Promise<PriceAlert> {
    const { data } = await api.patch<{ alert: PriceAlert }>(`/alerts/${id}`, patch);
    return data.alert;
  },

  async pause(id: string): Promise<PriceAlert> {
    const { data } = await api.post<{ alert: PriceAlert }>(`/alerts/${id}/pause`);
    return data.alert;
  },

  /** Re-arms a paused, triggered or expired alert. */
  async resume(id: string): Promise<PriceAlert> {
    const { data } = await api.post<{ alert: PriceAlert }>(`/alerts/${id}/resume`);
    return data.alert;
  },

  async remove(id: string): Promise<void> {
    await api.delete(`/alerts/${id}`);
  },

  /** Open the alert SSE stream. Returns the EventSource so the caller can close it. */
  subscribe(handlers: {
    onSnapshot?: (alerts: PriceAlert[]) => void;
    onUpdated?: (alert: PriceAlert) => void;
    onDeleted?: (id: string) => void;
    onFired?: (event: AlertFiredEvent) => void;
  }): EventSource {
    const es = new EventSource('/alerts/events', { withCredentials: true });
    es.addEventListener('snapshot', (e) => handlers.onSnapshot?.(JSON.parse((e as MessageEvent).data)));
    es.addEventListener('updated', (e) => handlers.onUpdated?.(JSON.parse((e as MessageEvent).data)));
    es.addEventListener('deleted', (e) => handlers.onDeleted?.(JSON.parse((e as MessageEvent).data).id));
    es.addEventListener('fired', (e) => handlers.onFired?.(JSON.parse((e as MessageEvent).data)));
    return es;
  },
};
