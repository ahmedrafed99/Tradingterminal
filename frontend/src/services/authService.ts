import api from './api';
import { dedup } from '../utils/dedup';
import { metricCollector } from './monitor/metricCollector';

export interface AuthStatus {
  connected: boolean;
  baseUrl: string;
  defaultExchange?: string;
  exchanges?: Record<string, { connected: boolean; baseUrl?: string; exchange?: string; label?: string }>;
}

/** The server's own reason for refusing a login, when it gave one. */
function withReason(err: unknown): unknown {
  const reason = (err as { response?: { data?: { errorMessage?: string } } })?.response?.data?.errorMessage;
  return reason ? new Error(reason) : err;
}

export const authService = {
  async connect(userName: string, apiKey: string, baseUrl?: string, exchange = 'projectx'): Promise<void> {
    const startTime = performance.now();
    let ok = true;
    try { await api.post('/auth/connect', { exchange, userName, apiKey, baseUrl }); }
    catch (e) { ok = false; throw withReason(e); }
    finally { metricCollector.onApiCall('POST', '/auth/connect', performance.now() - startTime, ok); }
  },

  /** Where to send the user to approve access on cTrader. */
  async ctraderLoginUrl(): Promise<string> {
    const res = await api.get<{ url: string }>('/auth/ctrader/login-url');
    return res.data.url;
  },

  /** Finish "Log in with cTrader" with the code cTrader redirected back with. */
  async connectCTrader(code: string): Promise<void> {
    await api.post('/auth/connect', { exchange: 'ctrader', credentials: { code } });
  },

  /** Connect a broker with the keys the user typed. Returns the new connection's id. */
  async connectKeys(exchange: string, keys: Record<string, string>, remember: boolean, label?: string): Promise<string> {
    try {
      const res = await api.post<{ connectionId: string }>('/auth/connect', {
        exchange,
        credentials: { ...keys, remember: String(remember), ...(label ? { label } : {}) },
      });
      return res.data.connectionId;
    } catch (err) {
      throw withReason(err);
    }
  },

  /** Reconnect a broker with a login the server saved. */
  async reconnectSaved(exchange: string, connectionId: string): Promise<void> {
    try { await api.post('/auth/connect', { exchange, connectionId }); }
    catch (err) { throw withReason(err); }
  },

  /** The user's own name for a connection; empty goes back to the default one. */
  async rename(connectionId: string, name: string): Promise<void> {
    await api.post('/auth/rename', { connectionId, name });
  },

  async disconnect(exchange?: string): Promise<void> {
    const startTime = performance.now();
    let ok = true;
    try { await api.post('/auth/disconnect', exchange ? { exchange } : {}); }
    catch (e) { ok = false; throw e; }
    finally { metricCollector.onApiCall('POST', '/auth/disconnect', performance.now() - startTime, ok); }
  },

  getStatus: dedup(async (): Promise<AuthStatus> => {
    const res = await api.get<AuthStatus>('/auth/status');
    return res.data;
  }),

  /** Whether each connection the server holds still answers, by connection id. */
  async health(): Promise<Record<string, { ok: boolean; reason?: string }>> {
    const res = await api.get<{ connections: Record<string, { ok: boolean; reason?: string }> }>('/auth/health');
    return res.data.connections ?? {};
  },

  async listExchanges(): Promise<{ exchanges: string[]; connected: string[] }> {
    const res = await api.get<{ exchanges: string[]; connected: string[] }>('/auth/exchanges');
    return res.data;
  },
};
