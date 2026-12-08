/** The top bar "ms" (the way into the monitor) works for every broker, not only TopstepX. */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { BrokerSocketAdapter } from '../adapters/brokerSocket/brokerSocketAdapter';
import { createCompositeAdapter } from '../adapters/compositeAdapter';
import type { RealtimeAdapter } from '../adapters/types';

class FakeSocket {
  static OPEN = 1;
  static CONNECTING = 0;
  static last: FakeSocket;
  readyState = 0;
  sent: { action: string; id?: string }[] = [];
  onopen?: () => void;
  onmessage?: (e: { data: string }) => void;
  onclose?: () => void;
  onerror?: () => void;
  constructor() { FakeSocket.last = this; }
  send(raw: string) { this.sent.push(JSON.parse(raw)); }
  close() {}
  open() { this.readyState = 1; this.onopen?.(); }
  receive(msg: object) { this.onmessage?.({ data: JSON.stringify(msg) }); }
}

function socketAdapter() {
  vi.stubGlobal('WebSocket', FakeSocket);
  vi.stubGlobal('location', { protocol: 'http:', host: 'app' });
  return new BrokerSocketAdapter({ path: '/ws/x' });
}

afterEach(() => { vi.unstubAllGlobals(); });

describe('speed and feed state of a broker', () => {
  it('times a round trip over its socket', async () => {
    const adapter = socketAdapter();
    expect(await adapter.ping()).toBe(-1);
    await adapter.connect();
    FakeSocket.last.open();
    const ms = adapter.ping();
    const sent = FakeSocket.last.sent.find((m) => m.action === 'ping')!;
    FakeSocket.last.receive({ event: 'pong', id: sent.id });
    expect(await ms).toBeGreaterThanOrEqual(0);
  });

  it('reports what the server says about the broker', async () => {
    const adapter = socketAdapter();
    expect(adapter.hubStates()).toEqual({ market: 'disconnected', user: 'disconnected' });
    await adapter.connect();
    FakeSocket.last.open();
    expect(adapter.hubStates()).toEqual({ market: 'connected', user: 'connected' });
    FakeSocket.last.receive({ event: 'hubState', hub: 'user', state: 'reconnecting' });
    expect(adapter.hubStates().user).toBe('reconnecting');
  });

  it("measures the active account's broker", async () => {
    const stub = (ms: number) => ({ ping: async () => ms }) as unknown as RealtimeAdapter;
    let active: string | null = null;
    const composite = createCompositeAdapter({
      broker: stub(1),
      viewOnly: stub(2),
      own: { other: stub(3) },
      brokerOfAccount: (id) => (id === 'B' ? 'other' : undefined),
      activeAccountId: () => active,
    });
    expect(await composite.ping()).toBe(1);
    active = 'B';
    expect(await composite.ping()).toBe(3);
  });
});
