/**
 * TopstepX protection rule 5 (docs/shared/testing/), server side: live updates from TopstepX
 * reach the browser tabs of the user who owns the account, and nobody else's.
 */
import { describe, it, expect, vi, beforeAll } from 'vitest';

const hubs = vi.hoisted(() => [] as { url: string; invoked: unknown[][]; emit: (event: string, ...args: unknown[]) => void }[]);

vi.mock('@microsoft/signalr', () => {
  const HubConnectionState = { Connected: 'Connected', Reconnecting: 'Reconnecting', Disconnected: 'Disconnected' };
  class HubConnectionBuilder {
    private url = '';
    withUrl(url: string) { this.url = url; return this; }
    withAutomaticReconnect() { return this; }
    configureLogging() { return this; }
    build() {
      const handlers: Record<string, (...args: unknown[]) => void> = {};
      const hub = {
        url: this.url, invoked: [] as unknown[][], state: HubConnectionState.Connected,
        on: (e: string, h: (...args: unknown[]) => void) => { handlers[e] = h; },
        emit: (e: string, ...args: unknown[]) => handlers[e]?.(...args),
        invoke: async (...args: unknown[]) => { hub.invoked.push(args); },
        start: async () => {}, stop: async () => {},
        onreconnecting: () => {}, onreconnected: () => {}, onclose: () => {},
      };
      hubs.push(hub);
      return hub;
    }
  }
  return { HubConnectionBuilder, HubConnectionState, HttpTransportType: { WebSockets: 1 }, LogLevel: { Warning: 3 } };
});
vi.mock('../../utils/debugLog', () => ({ debugLog: { log: vi.fn() } }));

import { realtimeService } from '../../services/realtimeService';
import { connectionKey } from '../../adapters/registry';

const NQ = 'CON.F.US.ENQ.U26';

function browser(userId: number) {
  const received: { event: string; data?: Record<string, unknown> }[] = [];
  let onMessage: (raw: string) => void = () => {};
  const ws = {
    readyState: 1,
    send: (json: string) => { received.push(JSON.parse(json)); },
    on: (e: string, h: (raw: string) => void) => { if (e === 'message') onMessage = h; },
  };
  realtimeService.registerClient(ws as never, userId);
  return {
    command: (msg: unknown) => onMessage(JSON.stringify(msg)),
    events: (name: string) => received.filter((m) => m.event === name),
  };
}

let owner: ReturnType<typeof browser>;
let stranger: ReturnType<typeof browser>;

beforeAll(async () => {
  const key = connectionKey(1, 'trader');
  realtimeService.registerConnectionAccounts(key, ['7']);
  await realtimeService.connect(key, 'token', 'https://rtc.topstepx.com');
  owner = browser(1);
  stranger = browser(2);
  owner.command({ cmd: 'subscribeQuotes', contractId: NQ });
  owner.command({ cmd: 'subscribeUser', accountId: '7' });
});

const marketHub = () => hubs.find((h) => h.url.endsWith('/hubs/market'))!;
const userHub = () => hubs.find((h) => h.url.endsWith('/hubs/user'))!;

describe('rule 5: live updates reach the right user', () => {
  it('subscribes at TopstepX', () => {
    expect(marketHub().invoked).toContainEqual(['SubscribeContractQuotes', NQ]);
    expect(userHub().invoked.some((args) => args.includes(7))).toBe(true);
  });

  it('forwards prices', () => {
    marketHub().emit('GatewayQuote', NQ, { lastPrice: 20000 });
    expect(owner.events('GatewayQuote')).toHaveLength(1);
    expect(stranger.events('GatewayQuote')).toHaveLength(0);
  });

  it('forwards orders, positions and fills to the owner only, with text ids', () => {
    userHub().emit('GatewayUserOrder', [{ action: 0, data: { id: 5, accountId: 7, contractId: NQ } }]);
    userHub().emit('GatewayUserPosition', [{ action: 0, data: { id: 6, accountId: 7, contractId: NQ } }]);
    userHub().emit('GatewayUserTrade', [{ action: 0, data: { id: 8, accountId: 7, orderId: 5 } }]);
    expect(owner.events('GatewayUserOrder')[0].data).toMatchObject({ id: '5', accountId: '7' });
    expect(owner.events('GatewayUserPosition')[0].data).toMatchObject({ id: '6', accountId: '7' });
    expect(owner.events('GatewayUserTrade')[0].data).toMatchObject({ id: '8', orderId: '5' });
    for (const e of ['GatewayUserOrder', 'GatewayUserPosition', 'GatewayUserTrade']) expect(stranger.events(e)).toHaveLength(0);
  });
});
