import { describe, it, expect, vi, afterEach } from 'vitest';
import { BrokerSocketAdapter } from '../adapters/brokerSocket/brokerSocketAdapter';

class FakeSocket {
  static CONNECTING = 0;
  static OPEN = 1;
  static all: FakeSocket[] = [];
  readyState = 0;
  closed = false;
  onopen?: () => void;
  onmessage?: (e: { data: string }) => void;
  onclose?: () => void;
  onerror?: () => void;
  url: string;
  constructor(url: string) { this.url = url; FakeSocket.all.push(this); }
  send() {}
  close() { this.closed = true; }
}

afterEach(() => { vi.unstubAllGlobals(); FakeSocket.all = []; });

describe('a broker with several connections', () => {
  it('follows each account over its own socket', () => {
    vi.stubGlobal('WebSocket', FakeSocket);
    vi.stubGlobal('location', { protocol: 'http:', host: 'app' });
    const adapter = new BrokerSocketAdapter({ path: '/ws/hl', socketPerAccount: true });
    const orders = vi.fn();
    adapter.onOrder(orders);

    adapter.subscribeQuotes('HL.BTC');
    adapter.subscribeUserEvents('0xa');
    adapter.subscribeUserEvents('0xb:testnet');

    expect(FakeSocket.all.map((s) => s.url)).toEqual([
      'ws://app/ws/hl', 'ws://app/ws/hl?account=0xa', 'ws://app/ws/hl?account=0xb%3Atestnet',
    ]);
    FakeSocket.all[2].onmessage!({ data: JSON.stringify({ event: 'GatewayUserOrder', data: { id: '1' }, action: 1 }) });
    expect(orders).toHaveBeenCalledWith({ id: '1' }, 1);

    adapter.releaseAccounts(['0xa']);
    expect(FakeSocket.all.map((s) => s.closed)).toEqual([false, true, false]);
  });
});
