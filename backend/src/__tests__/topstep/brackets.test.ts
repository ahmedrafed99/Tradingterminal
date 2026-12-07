/**
 * TopstepX protection rule 3 (docs/shared/testing/), server-managed brackets: an order goes through
 * the real order routes, the broker's events are replayed, and what reaches the gateway is checked.
 * Same scenario and numbers as the app-side checks. Never edit an expectation just to make it pass.
 */
import { describe, it, expect, vi, beforeAll, afterAll, beforeEach } from 'vitest';
import express from 'express';
import fs from 'fs';
import os from 'os';
import path from 'path';
import type { Server } from 'http';
import type { AddressInfo } from 'net';

vi.mock('axios', () => ({ default: { post: vi.fn(), get: vi.fn(), isAxiosError: () => false } }));
vi.mock('../../identity/session', () => ({ userIdOf: () => 1 }));
vi.mock('../../services/blacklistService', () => ({ isBlacklisted: async () => false }));
vi.mock('../../utils/debugLog', () => ({ debugLog: { log: vi.fn() } }));

import orderRoutes from '../../routes/orderRoutes';
import { setAdapter, registerAccountConnection } from '../../adapters/registry';
import { realtimeService } from '../../services/realtimeService';
import { bracketEngine, BRACKET_TIMING } from '../../services/bracketEngine';
import * as eventsService from '../../services/eventsService';
import { useGateway, connectedAdapter, sentTo } from './gateway';

const NQ = 'CON.F.US.ENQ.U26';
const file = path.join(os.tmpdir(), `brackets-test-${process.pid}.json`);
let server: Server;
let base: string;
let nextId: number;
let openOrders: { id: number; contractId: string; side: number; type: number; size: number; status: number }[];
let positions: { contractId: string; size: number }[];
let trades: { orderId: number; contractId: string; side: number; price: number; size: number }[];
let refuse: (url: string, body: unknown) => boolean;

function gateway(url: string, body: unknown) {
  if (refuse(url, body)) return { success: false, errorMessage: 'refused' };
  if (url.endsWith('/api/Order/place')) return { success: true, orderId: ++nextId };
  if (url.endsWith('/api/Order/searchOpen')) return { success: true, orders: openOrders };
  if (url.endsWith('/api/Position/searchOpen')) return { success: true, positions };
  if (url.endsWith('/api/Trade/search')) return { success: true, trades };
  return undefined;
}

const targets = (...sizes: number[]) => sizes.map((size, i) => ({ id: `tp${i}`, points: 10 * (i + 1), size }));
const plan = (stop: number, tps = targets(1, 1, 3), conditions: unknown[] = []) => ({
  config: { stopLoss: { points: stop, type: 'Stop' }, takeProfits: tps, conditions },
  contract: { tickSize: 0.25, ticksPerPoint: 4 },
});
const entry = { accountId: '7', contractId: NQ, contractName: 'NQU6', type: 2, side: 0, size: 5 };
const target = { accountId: 7, contractId: NQ, type: 1, side: 1 };

async function call(method: string, url: string, body: unknown) {
  const res = await fetch(`${base}${url}`, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  return res.json() as Promise<Record<string, unknown>>;
}
const place = (managedBracket: unknown = plan(10), order: Record<string, unknown> = {}) =>
  call('POST', '/place', { ...entry, stopLossBracket: { ticks: -40, type: 4 }, ...order, managedBracket });

async function settle() {
  await bracketEngine.idle();
  await new Promise((r) => setTimeout(r, 20));
  await bracketEngine.idle();
}
async function orderEvent(o: Record<string, unknown>) {
  realtimeService.emit('order', { accountId: '7', contractId: NQ, status: 2, type: 1, side: 1, size: 1, filledPrice: 20000, ...o });
  await settle();
}
async function positionEvent(size: number) {
  realtimeService.emit('position', { accountId: '7', contractId: NQ, size });
  await settle();
}

/** Buy 5 with a stop and targets of 1, 1 and 3. The broker's stop is 900, the entry 101. */
async function filledEntry(managedBracket = plan(10)) {
  await place(managedBracket);
  await orderEvent({ id: '900', status: 8, type: 4, size: 5 });
  await orderEvent({ id: '101', side: 0, type: 2, size: 5 });
}
/** Everything the broker would still list as open after filledEntry(). */
const allOpen = () => [[900, 4, 5], [102, 1, 1], [103, 1, 1], [104, 1, 3]]
  .map(([id, type, size]) => ({ id, contractId: NQ, side: 1, type, size, status: 1 }));
const sent = {
  placed: () => sentTo('/api/Order/place'),
  modified: () => sentTo('/api/Order/modify'),
  cancelled: () => sentTo('/api/Order/cancel'),
};

beforeAll(async () => {
  process.env.BRACKET_SESSIONS_FILE = file;
  BRACKET_TIMING.stopDiscoveryMs = 5;
  BRACKET_TIMING.stopCorrectionMs = 1;
  useGateway();
  setAdapter(1, 'trader', await connectedAdapter());
  registerAccountConnection(1, '7', 'trader');
  registerAccountConnection(1, '8', 'trader');
  const app = express();
  app.use(express.json());
  app.use('/orders', orderRoutes);
  await new Promise<void>((r) => { server = app.listen(0, r); });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/orders`;
});
afterAll(() => { server.close(); fs.rmSync(file, { force: true }); });
beforeEach(async () => {
  await settle();
  bracketEngine.reset();
  fs.rmSync(file, { force: true });
  vi.clearAllMocks();
  nextId = 100;
  openOrders = [];
  positions = [];
  trades = [];
  refuse = () => false;
  useGateway(gateway);
});

describe('placing', () => {
  it('sends the broker only the order and its stop', async () => {
    const reply = await place();
    expect(reply).toEqual({ success: true, orderId: 101, bracketManaged: true });
    expect(sent.placed()).toEqual([{ ...entry, accountId: 7, stopLossBracket: { ticks: -40, type: 4 } }]);
  });

  it('forgets the bracket when the entry is refused', async () => {
    refuse = (url) => url.endsWith('/api/Order/place');
    const reply = await place();
    expect(reply.bracketManaged).toBeUndefined();
    expect(bracketEngine.sessionCount()).toBe(0);
  });
});

describe('after the fill, with no app open', () => {
  it('places the targets', async () => {
    await filledEntry();
    expect(sent.placed().slice(1)).toEqual([
      { ...target, size: 1, limitPrice: 20010 },
      { ...target, size: 1, limitPrice: 20020 },
      { ...target, size: 3, limitPrice: 20030 },
    ]);
  });

  it('places them when the fill beats the reply to the order', async () => {
    const gate = vi.fn((url: string, body: unknown) => {
      if (url.endsWith('/api/Order/place') && (body as { type: number }).type === 2) {
        realtimeService.emit('order', { id: '101', accountId: '7', contractId: NQ, status: 2, type: 2, side: 0, size: 5, filledPrice: 20000 });
      }
      return gateway(url, body);
    });
    useGateway(gate);
    await place();
    await settle();
    expect(sent.placed()).toHaveLength(4);
  });

  it('shrinks the stop as targets fill, and moves it to breakeven when asked', async () => {
    await filledEntry(plan(10, targets(1, 1, 3), [{ id: 'c', trigger: { kind: 'tpFilled', tpIndex: 0 }, action: { kind: 'moveSLToBreakeven' } }]));
    await orderEvent({ id: '102' });
    expect(sent.modified()).toEqual([
      { accountId: 7, orderId: 900, size: 4 },
      { accountId: 7, orderId: 900, stopPrice: 20000 },
    ]);
  });

  it('uses the size a target was changed to on the chart', async () => {
    await filledEntry();
    await orderEvent({ id: '102', status: 1, size: 2 });
    await orderEvent({ id: '102', size: 2 });
    expect(sent.modified()).toEqual([{ accountId: 7, orderId: 900, size: 3 }]);
  });

  it('cancels the leftover targets when the stop fills', async () => {
    await filledEntry();
    openOrders = allOpen().slice(1);
    await orderEvent({ id: '900', type: 4, size: 5 });
    expect(sent.cancelled()).toEqual([102, 103, 104].map((orderId) => ({ accountId: 7, orderId })));
    expect(bracketEngine.sessionCount()).toBe(0);
  });

  it('cancels its own orders when the position is closed', async () => {
    await filledEntry();
    openOrders = allOpen();
    await positionEvent(0);
    expect(sent.cancelled()).toEqual([900, 102, 103, 104].map((orderId) => ({ accountId: 7, orderId })));
  });

  it('moves the stop when a profit level is reached, once', async () => {
    await filledEntry(plan(10, targets(1, 1, 3), [{ id: 'p', trigger: { kind: 'profitReached', points: 8 }, action: { kind: 'moveSLToPrice', points: 2 } }]));
    realtimeService.emit('quote', NQ, { lastPrice: 20007.75 });
    await settle();
    expect(sent.modified()).toEqual([]);
    realtimeService.emit('tick', NQ, [{ price: 20008 }]);
    realtimeService.emit('tick', NQ, [{ price: 20012 }]);
    await settle();
    expect(sent.modified()).toEqual([{ accountId: 7, orderId: 900, stopPrice: 20002 }]);
  });

  it('places its own stop when none went with the entry', async () => {
    await place(plan(10), { stopLossBracket: undefined });
    await orderEvent({ id: '101', side: 0, type: 2, size: 5 });
    expect(sent.placed()[1]).toEqual({ accountId: 7, contractId: NQ, type: 4, side: 1, size: 5, stopPrice: 19990 });
  });

  it('never places more targets than contracts', async () => {
    await place(plan(10, targets(1, 1, 1)), { size: 2 });
    await orderEvent({ id: '101', side: 0, type: 2, size: 2 });
    expect(sent.placed().slice(1).map((o) => (o as { size: number }).size)).toEqual([1, 1]);
  });

  it('drops the bracket when the entry is cancelled', async () => {
    await place();
    await orderEvent({ id: '101', status: 3, side: 0, size: 5 });
    expect(bracketEngine.sessionCount()).toBe(0);
    expect(sent.placed()).toHaveLength(1);
  });

  it('follows a leg dragged before the fill', async () => {
    await place();
    const reply = await call('PUT', '/bracket-plan', { accountId: '7', orderId: '101', config: plan(15, [{ id: 'a', points: 12, size: 5 }]).config });
    expect(reply).toEqual({ success: true });
    await orderEvent({ id: '900', status: 8, type: 4, size: 5 });
    await orderEvent({ id: '101', side: 0, type: 2, size: 5 });
    expect(sent.placed().slice(1)).toEqual([{ ...target, size: 5, limitPrice: 20012 }]);
    expect(sent.modified()).toEqual([{ accountId: 7, orderId: 900, stopPrice: 19985 }]);
  });

  it('keeps a warning until the app is opened', async () => {
    refuse = (url, body) => url.endsWith('/api/Order/place') && (body as { type: number }).type === 4;
    await place(plan(10), { stopLossBracket: undefined });
    await orderEvent({ id: '101', side: 0, type: 2, size: 5 });
    await new Promise((r) => setTimeout(r, 2500)); // three attempts at the stop
    await settle();
    const received: string[] = [];
    eventsService.addClient({ readyState: 1, on: () => {}, send: (m: string) => received.push(m) } as never, 1);
    expect(received.join()).toContain('UNPROTECTED');
  }, 10_000);
});

describe('short entries and the other rules', () => {
  async function filledShort(conditions: unknown[]) {
    await place(plan(10, targets(1, 1, 3), conditions), { side: 1, stopLossBracket: { ticks: 40, type: 4 } });
    await orderEvent({ id: '900', status: 8, type: 4, side: 0, size: 5 });
    await orderEvent({ id: '101', side: 1, type: 2, size: 5 });
  }

  it('prices a short bracket below the entry', async () => {
    await filledShort([]);
    expect(sent.placed().slice(1).map((o) => (o as { limitPrice: number }).limitPrice)).toEqual([19990, 19980, 19970]);
  });

  it('measures profit downwards for a short', async () => {
    await filledShort([{ id: 'p', trigger: { kind: 'profitReached', points: 8 }, action: { kind: 'moveSLToBreakeven' } }]);
    realtimeService.emit('quote', NQ, { lastPrice: 20008 });
    await settle();
    expect(sent.modified()).toEqual([]);
    realtimeService.emit('quote', NQ, { lastPrice: 19992 });
    await settle();
    expect(sent.modified()).toEqual([{ accountId: 7, orderId: 900, stopPrice: 20000 }]);
  });

  it('moves the stop to an earlier target', async () => {
    await filledEntry(plan(10, targets(1, 1, 3), [{ id: 'c', trigger: { kind: 'tpFilled', tpIndex: 1 }, action: { kind: 'moveSLToTP', tpIndex: 0 } }]));
    await orderEvent({ id: '103' });
    expect(sent.modified()).toContainEqual({ accountId: 7, orderId: 900, stopPrice: 20010 });
  });

  it('cancels the remaining targets when a rule says so', async () => {
    await filledEntry(plan(10, targets(1, 1, 3), [{ id: 'c', trigger: { kind: 'tpFilled', tpIndex: 0 }, action: { kind: 'cancelRemainingTPs' } }]));
    openOrders = allOpen().filter((o) => o.id !== 102);
    await orderEvent({ id: '102' });
    expect(sent.cancelled()).toEqual([103, 104].map((orderId) => ({ accountId: 7, orderId })));
  });

  it('warns when the broker stop never shows up', async () => {
    const received: string[] = [];
    eventsService.addClient({ readyState: 1, on: () => {}, send: (m: string) => received.push(m) } as never, 1);
    await place();
    await orderEvent({ id: '101', side: 0, type: 2, size: 5 });
    await new Promise((r) => setTimeout(r, 30));
    await settle();
    expect(received.join()).toContain('Could not track native SL order');
  });
});

describe('copy trading', () => {
  /** Main account 7 (entry 101, targets 102-104) and follower 8 (entry 105, targets 106-108). */
  async function copied() {
    await filledEntry();
    await place({ ...plan(10), follows: '101' }, { accountId: '8' });
    await orderEvent({ id: '105', accountId: '8', side: 0, type: 2, size: 5 });
  }

  it('moves and cancels the follower target along with the main one', async () => {
    await copied();
    await call('PATCH', '/modify', { accountId: '7', orderId: '103', limitPrice: 20025 });
    await call('POST', '/cancel', { accountId: '7', orderId: '104' });
    await settle();
    expect(sent.modified()).toContainEqual({ accountId: 8, orderId: 107, limitPrice: 20025 });
    expect(sent.cancelled()).toContainEqual({ accountId: 8, orderId: 108 });
  });

  it('passes a leg dragged before the fill on to the follower', async () => {
    await place();
    await place({ ...plan(10), follows: '101' }, { accountId: '8' });
    await call('PUT', '/bracket-plan', { accountId: '7', orderId: '101', config: plan(10, [{ id: 'a', points: 12, size: 5 }]).config });
    await orderEvent({ id: '102', accountId: '8', side: 0, type: 2, size: 5 });
    expect(sent.placed().slice(2)).toEqual([{ ...target, accountId: 8, size: 5, limitPrice: 20012 }]);
  });
});

describe('after a server restart', () => {
  const restart = async () => {
    bracketEngine.reset();
    bracketEngine.resume(1);
    await settle();
  };
  const trade = (orderId: number, side: number, size: number, price = 20000) => ({ orderId, contractId: NQ, side, size, price });

  it('still places the targets for an entry that filled meanwhile', async () => {
    await place();
    openOrders = allOpen().slice(0, 1);
    positions = [{ contractId: NQ, size: 5 }];
    trades = [trade(101, 0, 5)];
    await restart();
    expect(sent.placed().slice(1)).toHaveLength(3);
  });

  it('places nothing for an entry only partly filled before it was cancelled', async () => {
    await place();
    positions = [{ contractId: NQ, size: 2 }];
    trades = [trade(101, 0, 2)];
    await restart();
    expect(sent.placed()).toHaveLength(1);
    expect(bracketEngine.sessionCount()).toBe(0);
  });

  it('still finds a stop it was looking for', async () => {
    await place();
    await orderEvent({ id: '101', side: 0, type: 2, size: 5 }); // filled, stop not seen yet
    bracketEngine.reset();
    openOrders = allOpen();
    positions = [{ contractId: NQ, size: 5 }];
    trades = [trade(101, 0, 5)];
    bracketEngine.resume(1);
    await settle();
    await orderEvent({ id: '102' });
    expect(sent.modified()).toEqual([{ accountId: 7, orderId: 900, size: 4 }]);
  });

  it('shrinks the stop for a target that filled meanwhile', async () => {
    await filledEntry();
    openOrders = allOpen().filter((o) => o.id !== 102);
    positions = [{ contractId: NQ, size: 4 }];
    trades = [trade(101, 0, 5), trade(102, 1, 1, 20010)];
    await restart();
    expect(sent.modified()).toEqual([{ accountId: 7, orderId: 900, size: 4 }]);
  });

  it('cleans up a position closed meanwhile', async () => {
    await filledEntry();
    openOrders = allOpen();
    trades = [trade(101, 0, 5), trade(555, 1, 5)];
    await restart();
    expect(sent.cancelled()).toHaveLength(4);
    expect(bracketEngine.sessionCount()).toBe(0);
  });

  it('keeps the stop when the position list is empty but nothing shows it closed', async () => {
    await filledEntry();
    openOrders = allOpen();
    trades = [trade(101, 0, 5)];
    await restart();
    expect(sent.cancelled()).toEqual([]);
  });

  it('does nothing when the broker cannot be read', async () => {
    await filledEntry();
    refuse = (url) => url.endsWith('/api/Trade/search');
    await restart();
    expect(sent.cancelled()).toEqual([]);
    expect(bracketEngine.sessionCount()).toBe(1);
  });
});
