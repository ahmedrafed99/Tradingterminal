import { describe, it, expect, vi } from 'vitest';
import axios from 'axios';
import { getAdapter } from '../adapters/registry';
import { connectBroker, disconnectBroker, renameConnection } from '../services/brokerConnections';
import type { CredentialProfile } from '../services/credentialStore';

const saved = vi.hoisted(() => new Map<string, unknown>());

vi.mock('../services/credentialStore', () => ({
  findProfile: (_user: number, id: string) => saved.get(id),
  readProfiles: () => [...saved.values()],
  upsertProfile: (_user: number, p: { id: string }) => { saved.set(p.id, p); },
  usersWithLogins: () => [],
}));

describe('Disconnect', () => {
  it('keeps the saved login, flagged until it is connected again', async () => {
    const wallet = '0x' + 'c'.repeat(40);
    vi.spyOn(axios, 'post').mockImplementation(async (_url, body) => {
      const { type } = body as { type: string };
      if (type === 'userRole') return { data: { role: 'agent', data: { user: wallet } } };
      if (type === 'userAbstraction') return { data: 'default' };
      return { data: { assetPositions: [], marginSummary: { accountValue: '100' } } };
    });

    const id = await connectBroker(4, 'hyperliquid', { privateKey: `0x${'3'.repeat(64)}`, label: 'Main' });
    const login = () => saved.get(id) as CredentialProfile;

    disconnectBroker(4, id);
    expect(login()).toMatchObject({ disconnected: true, label: 'Main' });

    await connectBroker(4, 'hyperliquid', {}, id);
    expect(login().disconnected).toBeFalsy();

    renameConnection(4, id, 'Scalping');
    expect(login()).toMatchObject({ label: 'Scalping', secrets: { label: 'Scalping' } });
    expect(getAdapter(4, id).auth.getStatus()['label']).toBe('Scalping');

    renameConnection(4, id, '');
    expect(login().label).toBeUndefined();
    expect(login().secrets).not.toHaveProperty('label');

    disconnectBroker(4);
  });
});
