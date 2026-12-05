/**
 * TopstepX protection rules 1-3 (docs/shared/testing/), server side: a request from the app goes
 * through the real order routes and comes out as the expected TopstepX gateway call.
 * Never edit an expectation just to make it pass.
 */
import { describe, it, expect, vi, beforeAll, afterAll, beforeEach } from 'vitest';
import express from 'express';
import type { Server } from 'http';
import type { AddressInfo } from 'net';

vi.mock('axios', () => ({ default: { post: vi.fn(), get: vi.fn(), isAxiosError: () => false } }));
vi.mock('../../identity/session', () => ({ userIdOf: () => 1 }));
vi.mock('../../services/blacklistService', () => ({ isBlacklisted: async () => false }));
vi.mock('../../utils/debugLog', () => ({ debugLog: { log: vi.fn() } }));

import orderRoutes from '../../routes/orderRoutes';
import { setAdapter } from '../../adapters/registry';
import { useGateway, connectedAdapter, sentTo, GATEWAY } from './gateway';

let server: Server;
let base: string;

async function call(method: string, path: string, body: unknown) {
  const res = await fetch(`${base}${path}`, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  return { status: res.status, body: await res.json() as Record<string, unknown> };
}

const order = { accountId: '7', contractId: 'CON.F.US.ENQ.U26', contractName: 'NQU6', type: 2, side: 0, size: 1 };

beforeAll(async () => {
  useGateway();
  setAdapter(1, 'trader', await connectedAdapter());
  const app = express();
  app.use(express.json());
  app.use('/orders', orderRoutes);
  await new Promise<void>((r) => { server = app.listen(0, r); });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/orders`;
});
afterAll(() => { server.close(); });
beforeEach(() => { vi.clearAllMocks(); useGateway(); });

describe('rules 1-3: what reaches the TopstepX gateway', () => {
  it('places an order with a numeric account', async () => {
    const res = await call('POST', '/place', order);
    expect(res.body).toEqual({ success: true, orderId: 555 });
    expect(sentTo('/api/Order/place')).toEqual([{ ...order, accountId: 7 }]);
  });

  it('sends the stop and the single target with the entry', async () => {
    await call('POST', '/place', { ...order, stopLossBracket: { ticks: -40, type: 4 }, takeProfitBrackets: [{ ticks: 40, type: 1 }] });
    expect(sentTo('/api/Order/place')).toEqual([
      { ...order, accountId: 7, stopLossBracket: { ticks: -40, type: 4 }, takeProfitBracket: { ticks: 40, type: 1 } },
    ]);
  });

  it('refuses a part tick', async () => {
    const res = await call('POST', '/place', { ...order, stopLossBracket: { ticks: -2.5, type: 4 } });
    expect(res.status).toBe(400);
    expect(sentTo('/api/Order/place')).toEqual([]);
  });

  it('modifies and cancels with numeric ids', async () => {
    await call('PATCH', '/modify', { accountId: '7', orderId: '55', stopPrice: 19990, size: 2 });
    await call('POST', '/cancel', { accountId: '7', orderId: '55' });
    expect(sentTo('/api/Order/modify')).toEqual([{ accountId: 7, orderId: 55, stopPrice: 19990, size: 2 }]);
    expect(sentTo('/api/Order/cancel')).toEqual([{ accountId: 7, orderId: 55 }]);
  });

  it('swaps a stop for a trailing stop: new one first, then cancels the old', async () => {
    await call('POST', '/trail-toggle', { accountId: '7', orderId: '55', contractId: order.contractId, side: 1, size: 1, stopPrice: 19990, trailPrice: 10, targetType: 5 });
    expect(sentTo('/api/Order/place')).toEqual([{ accountId: 7, contractId: order.contractId, type: 5, side: 1, size: 1, trailPrice: 10 }]);
    expect(sentTo('/api/Order/cancel')).toEqual([{ accountId: 7, orderId: 55 }]);
  });

  it('logs in against the TopstepX address', async () => {
    await connectedAdapter();
    const { default: axios } = await import('axios');
    expect(axios.post).toHaveBeenCalledWith(`${GATEWAY}/api/Auth/loginKey`, { userName: 'trader', apiKey: 'key' }, expect.anything());
  });
});
