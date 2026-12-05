import { describe, it, expect, vi } from 'vitest';
import { getAdapter } from '../adapters/registry';
import { CtSession } from '../adapters/ctrader/session';
import { connectBroker, disconnectBroker, renameConnection } from '../services/brokerConnections';
import type { CredentialProfile } from '../services/credentialStore';

const saved = vi.hoisted(() => new Map<string, unknown>());

vi.mock('../services/credentialStore', () => ({
  findProfile: (_user: number, id: string) => saved.get(id),
  readProfiles: () => [...saved.values()],
  upsertProfile: (_user: number, p: { id: string }) => { saved.set(p.id, p); },
  usersWithLogins: () => [],
}));

describe('cTrader rename', () => {
  it('names the account after the connection, also after reconnecting', async () => {
    let logins = [111];
    vi.spyOn(CtSession.prototype, 'freshToken').mockResolvedValue('token');
    vi.spyOn(CtSession.prototype, 'request').mockRejectedValue(new Error('offline'));
    vi.spyOn(CtSession.prototype, 'loadAccounts').mockImplementation(async function (this: CtSession) {
      this.accounts = logins.map((login) => ({ id: login, login, isLive: true, broker: 'Pepper' }));
      return this.accounts;
    });
    vi.spyOn(console, 'warn').mockImplementation(() => {});

    const id = await connectBroker(7, 'ctrader', { refreshToken: 'r1' });
    const names = async () => ((await getAdapter(7, id).accounts.list()) as { accounts: { name: string }[] }).accounts.map((a) => a.name);
    expect(await names()).toEqual(['Pepper #111']);

    renameConnection(7, id, 'Gold');
    expect(await names()).toEqual(['Gold']);

    // A login saved with the name only on the profile
    const profile = saved.get(id) as CredentialProfile;
    saved.set(id, { ...profile, secrets: { refreshToken: 'r2' } });
    disconnectBroker(7, id);
    await connectBroker(7, 'ctrader', {}, id);
    expect(await names()).toEqual(['Gold']);
    expect(saved.get(id)).toMatchObject({ label: 'Gold', secrets: { label: 'Gold' } });

    logins = [111, 222];
    disconnectBroker(7, id);
    await connectBroker(7, 'ctrader', {}, id);
    expect(await names()).toEqual(['Gold #111', 'Gold #222']);

    renameConnection(7, id, '');
    expect(await names()).toEqual(['Pepper #111', 'Pepper #222']);

    disconnectBroker(7);
  });
});
