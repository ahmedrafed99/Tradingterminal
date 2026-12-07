import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import axios from 'axios';
import { connectBroker, disconnectBroker } from '../services/brokerConnections';
import { getAdapter } from '../adapters/registry';
import { addLockout, enforceLockouts, lockoutExpiry } from '../services/lockoutService';
import type { ExchangeAdapter } from '../adapters/types';
import { OrderSide, OrderType } from '../types/enums';

vi.mock('../services/credentialStore', () => ({
  findProfile: () => undefined,
  readProfiles: () => [],
  upsertProfile: () => {},
  usersWithLogins: () => [],
}));

const WALLET = '0x' + 'c'.repeat(40);
const HOUR = 3_600_000;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lockout-'));

beforeAll(() => { process.env.LOCKOUTS_FILE = path.join(dir, 'lockouts.json'); });
afterAll(() => {
  delete process.env.LOCKOUTS_FILE;
  fs.rmSync(dir, { recursive: true, force: true });
});

const order = { accountId: WALLET, contractId: 'HL.BTC', type: OrderType.Market, side: OrderSide.Buy, size: 1 };

describe('account lockout', () => {
  it('sends nothing to the broker for a locked account', async () => {
    const post = vi.spyOn(axios, 'post').mockImplementation(async (_url, body) => {
      const { type } = body as { type: string };
      if (type === 'userRole') return { data: { role: 'agent', data: { user: WALLET } } };
      if (type === 'userAbstraction') return { data: 'default' };
      return { data: { assetPositions: [], marginSummary: { accountValue: '100' } } };
    });
    const id = await connectBroker(7, 'hyperliquid', { privateKey: `0x${'3'.repeat(64)}` });
    const { orders, positions } = getAdapter(7, id);

    addLockout(7, WALLET, Date.now() + HOUR);
    post.mockClear();

    await expect(orders.place(order)).rejects.toThrow('locked');
    await expect(orders.modify({ accountId: WALLET, orderId: '1', stopPrice: 1 })).rejects.toThrow('locked');
    await expect(orders.cancel({ accountId: WALLET, orderId: '1' })).rejects.toThrow('locked');
    await expect(positions.closeContract!({ accountId: WALLET, contractId: 'HL.BTC' })).rejects.toThrow('locked');
    // Naming another account doesn't get around it: the connection still trades the locked one
    await expect(orders.place({ ...order, accountId: 'other' })).rejects.toThrow('locked');
    expect(post).not.toHaveBeenCalled();

    disconnectBroker(7);
  });

  it('lets orders through when unlocked or expired, and only locks that account', async () => {
    const place = vi.fn(async (_p: unknown) => ({ success: true }));
    const adapter = enforceLockouts(8, { auth: {}, orders: { place, modify: place, cancel: place }, positions: {} } as unknown as ExchangeAdapter);
    addLockout(8, 'locked', Date.now() + HOUR);
    addLockout(8, 'expired', Date.now() - 1);

    for (const accountId of ['free', 'expired']) await adapter.orders.place({ ...order, accountId });

    expect(place).toHaveBeenCalledTimes(2);
  });

  it('is never shortened', () => {
    const end = Date.now() + 4 * HOUR;
    addLockout(9, 'a', end);
    addLockout(9, 'a', Date.now() + HOUR);
    expect(lockoutExpiry(9, 'a')).toBe(end);
  });

  it('leaves TopstepX to enforce its own', () => {
    const adapter = { auth: { getRealtimeCredentials: () => null }, orders: {}, positions: {} } as unknown as ExchangeAdapter;
    const { orders } = adapter;
    expect(enforceLockouts(10, adapter).orders).toBe(orders);
  });
});
