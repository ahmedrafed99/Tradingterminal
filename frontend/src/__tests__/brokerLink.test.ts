/**
 * A chart follows its own broker's connection, and failed connections are retried.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { brokerLink, selectedLink, isDown, blocksChart, canBrowse, whileLoading } from '../utils/brokerLink';
import { startAutoReconnect, RETRY_DELAYS_MS } from '../hooks/useAutoReconnect';
import { reconnect } from '../services/reconnect';
import { useStore } from '../store/useStore';
import type { ConnectionProfile } from '../store/slices/connectionSlice';
import type { Contract } from '../services/marketDataService';

// The store reads browser storage as it loads
vi.hoisted(() => {
  const mem = new Map<string, string>();
  const storage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, v); },
    removeItem: (k: string) => { mem.delete(k); },
  };
  Object.assign(globalThis, { localStorage: storage, sessionStorage: storage });
});
vi.mock('../services/reconnect', () => ({ reconnect: vi.fn() }));

const conn = (id: string, exchange: string, status: ConnectionProfile['status']): ConnectionProfile =>
  ({ id, exchange, userName: id, baseUrl: '', status });
const contract = (id: string) => ({ id } as Contract);

describe('broker link', () => {
  const connections = [conn('hl', 'hyperliquid', 'connected'), conn('okx', 'okx-demo', 'error')];

  it('is down when only another broker is connected', () => {
    expect(brokerLink(connections, contract('OKX.DEMO.ETH'))?.status).toBe('error');
    expect(brokerLink(connections, contract('HL.ETH'))?.status).toBe('connected');
    expect(brokerLink(connections, contract('OKX.ETH'))?.status).toBe('none');
  });

  it('says nothing about a broker before the logins are read', () => {
    const missing = brokerLink([], contract('OKX.DEMO.ETH'))!;
    expect(isDown(whileLoading(missing, false))).toBe(false);
    expect(isDown(whileLoading(missing, true))).toBe(true);
  });

  it('keeps the chart of an exchange with public prices when its broker is down', () => {
    expect(blocksChart(brokerLink([], contract('OKX.DEMO.ETH')))).toBe(false);
    expect(blocksChart(brokerLink([], contract('HL.TEST.BTC')))).toBe(false);
    expect(blocksChart(brokerLink([], contract('CT.1.EURUSD')))).toBe(true);
    expect(blocksChart(brokerLink([], contract('CON.F.US.ENQ.U26')))).toBe(true);
  });

  it('lists the symbols of a public exchange without a login', () => {
    expect(canBrowse(brokerLink([], contract('OKX.ETH'))!.broker, false)).toBe(true);
    expect(canBrowse(brokerLink([], contract('CT.1.EURUSD'))!.broker, false)).toBe(false);
    expect(canBrowse(brokerLink([], contract('CT.1.EURUSD'))!.broker, true)).toBe(true);
  });

  it('shows the top bar the selected broker, not another one that failed', () => {
    const onHyperliquid = selectedLink(connections, { exchange: 'hyperliquid' }, contract('OKX.DEMO.ETH'));
    expect(onHyperliquid?.status).toBe('connected');
    expect(selectedLink(connections, { exchange: 'okx-demo' }, null)?.status).toBe('error');
    // No account selected: the chart's broker
    expect(selectedLink(connections, undefined, contract('OKX.DEMO.ETH'))?.status).toBe('error');
  });
});

describe('automatic reconnect', () => {
  afterEach(() => { vi.useRealTimers(); });

  it('retries failed connections only, waiting longer each time', () => {
    vi.useFakeTimers();
    useStore.setState({ connections: [conn('bad', 'okx', 'error'), conn('off', 'hyperliquid', 'disconnected')] });
    const stop = startAutoReconnect();

    vi.advanceTimersByTime(RETRY_DELAYS_MS[0] + 5_000);
    expect(reconnect).toHaveBeenCalledTimes(1);
    expect(vi.mocked(reconnect).mock.calls[0][0].id).toBe('bad');

    vi.advanceTimersByTime(RETRY_DELAYS_MS[1] - 5_000);
    expect(reconnect).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(10_000);
    expect(reconnect).toHaveBeenCalledTimes(2);
    stop();
  });
});
