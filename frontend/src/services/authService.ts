import api from './api';
import { dedup } from '../utils/dedup';
import { metricCollector } from './monitor/metricCollector';

export interface AuthStatus {
  connected: boolean;
  baseUrl: string;
  defaultExchange?: string;
  exchanges?: Record<string, { connected: boolean; baseUrl?: string; exchange?: string }>;
}

export const authService = {
  async connect(userName: string, apiKey: string, baseUrl?: string, exchange = 'projectx'): Promise<void> {
    const startTime = performance.now();
    let ok = true;
    try { await api.post('/auth/connect', { exchange, userName, apiKey, baseUrl }); }
    catch (e) { ok = false; throw e; }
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

  /** Connect Hyperliquid with an API wallet key. With `remember`, the server keeps it (encrypted). */
  async connectHyperliquid(privateKey: string, isTestnet: boolean, remember: boolean): Promise<void> {
    try {
      await api.post('/auth/connect', {
        exchange: 'hyperliquid',
        credentials: { privateKey, isTestnet: String(isTestnet), remember: String(remember) },
      });
    } catch (err) {
      const reason = (err as { response?: { data?: { errorMessage?: string } } })?.response?.data?.errorMessage;
      throw reason ? new Error(reason) : err;
    }
  },

  /** Reconnect a broker with the login the server saved. */
  async reconnectSaved(exchange: string): Promise<void> {
    await api.post('/auth/connect', { exchange });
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

  async listExchanges(): Promise<{ exchanges: string[]; connected: string[] }> {
    const res = await api.get<{ exchanges: string[]; connected: string[] }>('/auth/exchanges');
    return res.data;
  },
};
