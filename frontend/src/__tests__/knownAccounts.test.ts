/**
 * An account stays listed while its broker can't answer, and leaves with its login.
 */
import { describe, it, expect } from 'vitest';
import { accountsToRemember, withKnownAccounts } from '../utils/knownAccounts';
import type { Account } from '../services/accountService';
import type { ConnectionProfile } from '../store/slices/connectionSlice';

const account = (id: string, connectionId: string) => ({ id, connectionId } as Account);
const login = (id: string): ConnectionProfile => ({ id, userName: id, baseUrl: '', status: 'error' });

describe('known accounts', () => {
  const known = [account('okx-1', 'okx'), account('hl-1', 'hl')];

  it('adds back the accounts of a login that reports none', () => {
    const all = withKnownAccounts([account('hl-1', 'hl')], known, [login('okx'), login('hl')]);
    expect(all.map((a) => a.id)).toEqual(['hl-1', 'okx-1']);
  });

  it('leaves the list alone when the broker answered', () => {
    const live = [account('hl-2', 'hl')];
    expect(withKnownAccounts(live, known, [login('hl')])).toBe(live);
  });

  it('forgets the accounts of a removed login', () => {
    expect(withKnownAccounts([], known, [login('hl')]).map((a) => a.id)).toEqual(['hl-1']);
    expect(accountsToRemember(known, [login('hl')]).map((a) => a.id)).toEqual(['hl-1']);
  });
});
