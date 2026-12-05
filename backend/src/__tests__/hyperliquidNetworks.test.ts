import { describe, it, expect, vi } from 'vitest';
import axios from 'axios';
import { connectBroker, disconnectBroker } from '../services/brokerConnections';
import { listConnected, getAdapter, getAdapterForAccount, getAdapterForContract, findConnection } from '../adapters/registry';

vi.mock('../services/credentialStore', () => ({
  findProfile: () => undefined,
  readProfiles: () => [],
  upsertProfile: () => {},
  usersWithLogins: () => [],
}));

const KEY = `0x${'1'.repeat(64)}`;
const WALLET = '0x' + 'a'.repeat(40);
const WALLET2 = '0x' + 'b'.repeat(40);

describe('Hyperliquid live and testnet', () => {
  it('holds any number of accounts on one network', async () => {
    vi.spyOn(axios, 'post').mockImplementation(async (_url, body) => {
      const { type, user } = body as { type: string; user: string };
      // Each key is its own account here
      if (type === 'userRole') return { data: { role: 'agent', data: { user: `0x${user.slice(2).toLowerCase()}` } } };
      if (type === 'userAbstraction') return { data: 'default' };
      return { data: { assetPositions: [], marginSummary: { accountValue: '100' } } };
    });

    const first = await connectBroker(3, 'hyperliquid', { privateKey: KEY });
    const second = await connectBroker(3, 'hyperliquid', { privateKey: `0x${'2'.repeat(64)}` });
    // The same account again replaces itself
    expect(await connectBroker(3, 'hyperliquid', { privateKey: KEY })).toBe(first);

    expect(listConnected(3).sort()).toEqual([first, second].sort());
    for (const id of [first, second]) {
      const account = id.split(':')[1];
      expect(findConnection(3, 'hyperliquid', account)).toBe(getAdapter(3, id));
    }
    expect(findConnection(3, 'hyperliquid', 'someone else')).toBeNull();

    disconnectBroker(3);
  });

  it('are separate connections, even for the same wallet', async () => {
    vi.spyOn(axios, 'post').mockImplementation(async (_url, body) => {
      const { type } = body as { type: string };
      if (type === 'userRole') return { data: { role: 'agent', data: { user: WALLET } } };
      if (type === 'userAbstraction') return { data: 'default' };
      return { data: { assetPositions: [], marginSummary: { accountValue: '100' } } };
    });

    await connectBroker(1, 'hyperliquid-testnet', { privateKey: KEY });
    await connectBroker(1, 'hyperliquid', { privateKey: KEY });

    const liveId = `hyperliquid:${WALLET}`;
    const testId = `hyperliquid-testnet:${WALLET}`;
    expect(listConnected(1).sort()).toEqual([testId, liveId].sort());
    const live = getAdapter(1, liveId);
    const test = getAdapter(1, testId);
    expect(getAdapterForContract(1, 'HL.BTC')).toBe(live);
    expect(getAdapterForContract(1, 'HL.TEST.BTC')).toBe(test);
    expect(getAdapterForAccount(1, WALLET)).toBe(live);
    expect(getAdapterForAccount(1, `${WALLET}:testnet`)).toBe(test);

    disconnectBroker(1);
  });

  it('keeps an older testnet login on testnet', async () => {
    vi.spyOn(axios, 'post').mockImplementation(async (_url, body) => {
      const { type } = body as { type: string };
      if (type === 'userRole') return { data: { role: 'agent', data: { user: WALLET2 } } };
      if (type === 'userAbstraction') return { data: 'default' };
      return { data: { assetPositions: [], marginSummary: { accountValue: '100' } } };
    });

    expect(await connectBroker(2, 'hyperliquid', { privateKey: KEY, isTestnet: 'true' })).toBe(`hyperliquid-testnet:${WALLET2}`);

    disconnectBroker(2);
  });
});
