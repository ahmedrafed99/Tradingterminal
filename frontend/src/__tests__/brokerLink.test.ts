/**
 * A chart follows its own broker's connection.
 */
import { describe, it, expect, vi } from 'vitest';
import { brokerLink, selectedLink, isDown, blocksChart, canBrowse, whileLoading, quickOrderBlocker, warnsInStatus } from '../utils/brokerLink';
import { createCompositeAdapter } from '../adapters/compositeAdapter';
import type { RealtimeAdapter } from '../adapters/types';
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

  it('blocks the chart + button until the broker is connected', () => {
    expect(quickOrderBlocker(false, brokerLink(connections, contract('OKX.DEMO.ETH')))).toBe('Reconnect OKX demo to use it');
    expect(quickOrderBlocker(false, brokerLink(connections, contract('HL.ETH')))).toBeUndefined();
  });

  it('reports a public exchange as down only when an account on it is in use', () => {
    const okx = brokerLink(connections, contract('OKX.DEMO.ETH'))!;
    expect(warnsInStatus(okx, false)).toBe(false);
    expect(warnsInStatus(okx, true)).toBe(true);
    expect(warnsInStatus(brokerLink([], contract('CON.F.US.ENQ.U26'))!, false)).toBe(true);
  });

  it('measures the feed of the chart on screen when no account is in use', async () => {
    const feed = (ms: number) => ({ ping: async () => ms }) as unknown as RealtimeAdapter;
    const composite = createCompositeAdapter({
      broker: feed(1), viewOnly: feed(2), own: { okx: feed(3) },
      brokerOfAccount: () => undefined, activeAccountId: () => null, activeContractId: () => 'OKX.ETH',
    });
    expect(await composite.ping()).toBe(3);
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
