/**
 * A broken connection is noticed from the broker's private stream or a failed user request,
 * never on a timer, and only that one is marked as down.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { watchConnections } from '../services/connectionDown';
import { checkRestoredConnections } from '../services/restoredConnections';
import { authService } from '../services/authService';
import { reconnect } from '../services/reconnect';
import { noteFailedRequest, reportConnectionDown } from '../utils/connectionDownReports';
import { downAccountLink } from '../utils/brokerLink';
import { useStore } from '../store/useStore';
import type { ConnectionProfile } from '../store/slices/connectionSlice';
import type { Account } from '../services/accountService';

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
vi.mock('../services/authService', () => ({ authService: { health: vi.fn() } }));

const conn = (id: string, exchange = id): ConnectionProfile => ({ id, exchange, userName: id, baseUrl: '', status: 'connected' });
const statusOf = (id: string) => useStore.getState().connections.find((c) => c.id === id)?.status;
const health = vi.mocked(authService.health);

describe('selected account', () => {
  it('is down when its own connection is, even if the same broker has another one', () => {
    const connections: ConnectionProfile[] = [{ ...conn('a', 'hyperliquid'), status: 'error' }, conn('b', 'hyperliquid')];
    expect(downAccountLink(connections, { exchange: 'hyperliquid', connectionId: 'a' })?.status).toBe('error');
    expect(downAccountLink(connections, { exchange: 'hyperliquid', connectionId: 'b' })).toBeNull();
  });
});

describe('noticing a dropped connection', () => {
  let stop: () => void;
  beforeEach(() => {
    vi.resetAllMocks();
    useStore.setState({
      connections: [conn('okx'), conn('hl-1', 'hyperliquid'), conn('hl-2', 'hyperliquid')],
      accounts: [{ id: 'wallet-2', exchange: 'hyperliquid', connectionId: 'hl-2' } as Account],
    });
    stop = watchConnections();
  });
  afterEach(() => { stop(); vi.useRealTimers(); });

  it('asks nothing by itself', async () => {
    vi.useFakeTimers();
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(health).not.toHaveBeenCalled();
  });

  it('marks the account the stream names, leaving the rest', () => {
    reportConnectionDown({ exchange: 'hyperliquid', accountId: 'wallet-2', reason: 'gone' });
    expect(statusOf('hl-2')).toBe('error');
    expect(statusOf('hl-1')).toBe('connected');
    expect(statusOf('okx')).toBe('connected');
    expect(health).not.toHaveBeenCalled();
  });

  it('clears the notice when the stream comes back', () => {
    const whose = { exchange: 'hyperliquid', accountId: 'wallet-2' };
    reportConnectionDown({ ...whose, reason: 'gone' });
    reportConnectionDown({ ...whose, up: true });
    expect(statusOf('hl-2')).toBe('connected');
  });

  it('acts on a request only when the server says the connection caused the failure', () => {
    const request = { url: '/orders/place', data: JSON.stringify({ accountId: 'wallet-2' }) };
    noteFailedRequest(request, { errorMessage: 'Not enough margin' });
    expect(statusOf('hl-2')).toBe('connected');
    noteFailedRequest(request, { errorMessage: 'status code 401', connectionLost: true });
    expect(statusOf('hl-2')).toBe('error');
    expect(health).not.toHaveBeenCalled();
  });

  it('signs in again when the server holds no connection', () => {
    noteFailedRequest({ url: '/accounts' }, { errorMessage: 'Not connected', notHeld: true });
    expect(reconnect).toHaveBeenCalledTimes(3);
  });

  it('asks once after a page load, marking what no longer works', async () => {
    health.mockResolvedValue({ okx: { ok: false, reason: 'refused' }, 'hl-1': { ok: true }, 'hl-2': { ok: true } });
    await checkRestoredConnections();
    expect(health).toHaveBeenCalledTimes(1);
    expect(statusOf('okx')).toBe('error');
    expect(statusOf('hl-1')).toBe('connected');
  });
});
