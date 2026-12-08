/**
 * A connection that stops working mid-session is marked as down, and only that one.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { startConnectionHealth, HEALTH_CHECK_MS } from '../hooks/useConnectionHealth';
import { authService } from '../services/authService';
import { reconnect } from '../services/reconnect';
import { useStore } from '../store/useStore';
import type { ConnectionProfile } from '../store/slices/connectionSlice';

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

const conn = (id: string): ConnectionProfile => ({ id, exchange: id, userName: id, baseUrl: '', status: 'connected' });
const statusOf = (id: string) => useStore.getState().connections.find((c) => c.id === id)?.status;
const checks = (n: number) => vi.advanceTimersByTimeAsync(HEALTH_CHECK_MS * n);
const health = vi.mocked(authService.health);

describe('connection health', () => {
  let stop: () => void;
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    useStore.setState({ connections: [conn('okx'), conn('hyperliquid')] });
    stop = startConnectionHealth();
  });
  afterEach(() => { stop(); vi.useRealTimers(); });

  it('marks a failing broker as down after two checks, leaving the others', async () => {
    health.mockResolvedValue({ okx: { ok: false, reason: 'status code 401' }, hyperliquid: { ok: true } });
    await checks(1);
    expect(statusOf('okx')).toBe('connected');
    await checks(1);
    expect(statusOf('okx')).toBe('error');
    expect(statusOf('hyperliquid')).toBe('connected');
  });

  it('ignores a single hiccup', async () => {
    const ok = { okx: { ok: true }, hyperliquid: { ok: true } };
    const bad = { ...ok, okx: { ok: false } };
    health.mockResolvedValueOnce(bad).mockResolvedValueOnce(ok).mockResolvedValueOnce(bad);
    await checks(3);
    expect(statusOf('okx')).toBe('connected');
  });

  it('signs in again when the server no longer holds the connection', async () => {
    health.mockResolvedValue({ hyperliquid: { ok: true } });
    await checks(2);
    expect(reconnect).toHaveBeenCalledTimes(1);
    expect(vi.mocked(reconnect).mock.calls[0][0].id).toBe('okx');
  });

  it('asks nothing while the app is not on screen', async () => {
    vi.stubGlobal('document', { visibilityState: 'hidden' });
    await checks(3);
    expect(health).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it('says nothing when the app server cannot be reached', async () => {
    health.mockRejectedValue(new Error('Network Error'));
    await checks(3);
    expect(statusOf('okx')).toBe('connected');
    expect(reconnect).not.toHaveBeenCalled();
  });
});
