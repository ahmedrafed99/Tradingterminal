/**
 * TopstepX protection rules 5 and 7 (docs/shared/testing/), app side: live updates reach the
 * app, and other brokers never take over TopstepX instruments or accounts.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ProjectXRealtimeAdapter } from '../../adapters/projectx/realtimeAdapter';
import { createCompositeAdapter } from '../../adapters/compositeAdapter';
import { brokerOfContract, brokerIdOf, PROJECTX_ID } from '../../constants/brokers';
import type { RealtimeAdapter } from '../../adapters/types';

const NQ = 'CON.F.US.ENQ.U26';

class FakeSocket {
  static OPEN = 1;
  static last: FakeSocket;
  readyState = 1;
  sent: unknown[] = [];
  onopen?: () => void;
  onmessage?: (e: { data: string }) => void;
  onclose?: () => void;
  onerror?: () => void;
  url: string;
  constructor(url: string) { this.url = url; FakeSocket.last = this; }
  send(data: string) { this.sent.push(JSON.parse(data)); }
  close() {}
  receive(msg: unknown) { this.onmessage?.({ data: JSON.stringify(msg) }); }
}

describe('rule 5: live updates', () => {
  beforeEach(() => {
    vi.stubGlobal('WebSocket', FakeSocket);
    vi.stubGlobal('location', { protocol: 'http:', host: 'localhost:5173' });
  });

  async function connected() {
    const adapter = new ProjectXRealtimeAdapter();
    const done = adapter.connect();
    FakeSocket.last.onopen?.();
    await done;
    return { adapter, socket: FakeSocket.last };
  }

  it('subscribes to prices and the account', async () => {
    const { adapter, socket } = await connected();
    adapter.subscribeQuotes(NQ);
    adapter.subscribeQuotes(NQ);
    adapter.subscribeUserEvents('7');
    adapter.unsubscribeQuotes(NQ);
    expect(socket.url).toBe('ws://localhost:5173/ws/realtime');
    expect(socket.sent).toEqual([{ cmd: 'subscribeQuotes', contractId: NQ }, { cmd: 'subscribeUser', accountId: '7' }]);
  });

  it('delivers prices, orders, positions and fills', async () => {
    const { adapter, socket } = await connected();
    const got: unknown[] = [];
    adapter.onQuote((id, q) => got.push(['quote', id, q.lastPrice]));
    adapter.onOrder((o) => got.push(['order', o.id]));
    adapter.onPosition((p) => got.push(['position', p.id]));
    adapter.onTrade((t) => got.push(['trade', t.id]));
    socket.receive({ event: 'GatewayQuote', contractId: NQ, data: { lastPrice: 20000 } });
    socket.receive({ event: 'GatewayTrade', contractId: NQ, data: [{ price: 20001, size: 2 }] });
    socket.receive({ event: 'GatewayUserOrder', action: 1, data: { id: '1' } });
    socket.receive({ event: 'GatewayUserPosition', action: 1, data: { id: '2' } });
    socket.receive({ event: 'GatewayUserTrade', action: 1, data: { id: '3' } });
    expect(got).toEqual([['quote', NQ, 20000], ['quote', NQ, 20001], ['order', '1'], ['position', '2'], ['trade', '3']]);
  });
});

describe('rule 7: other brokers stay separate', () => {
  const fake = () => ({ subscribeQuotes: vi.fn(), subscribeUserEvents: vi.fn() });

  it('routes TopstepX instruments and accounts to TopstepX only', () => {
    const projectx = fake(), ctrader = fake(), hyperliquid = fake(), viewOnly = fake();
    const composite = createCompositeAdapter({
      broker: projectx as unknown as RealtimeAdapter,
      viewOnly: viewOnly as unknown as RealtimeAdapter,
      own: { ctrader: ctrader as unknown as RealtimeAdapter, hyperliquid: hyperliquid as unknown as RealtimeAdapter },
      brokerOfAccount: (id) => (id === '7' ? PROJECTX_ID : 'ctrader'),
    });
    composite.subscribeQuotes(NQ);
    composite.subscribeUserEvents('7');
    expect(projectx.subscribeQuotes).toHaveBeenCalledWith(NQ);
    expect(projectx.subscribeUserEvents).toHaveBeenCalledWith('7');
    for (const other of [ctrader, hyperliquid, viewOnly]) {
      expect(other.subscribeQuotes).not.toHaveBeenCalled();
      expect(other.subscribeUserEvents).not.toHaveBeenCalled();
    }
  });

  it('treats TopstepX ids and older saved connections as TopstepX', () => {
    expect(brokerOfContract(NQ)).toBeUndefined();
    expect(brokerIdOf({})).toBe(PROJECTX_ID);
  });
});
