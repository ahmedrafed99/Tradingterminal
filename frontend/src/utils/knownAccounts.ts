/**
 * A broker that can't answer reports no accounts. The ones it had are kept in the list (marked
 * as disconnected by the screens) for as long as its login is saved.
 */
import type { Account } from '../services/accountService';
import type { ConnectionProfile } from '../store/slices/connectionSlice';

export function withKnownAccounts(accounts: Account[], known: Account[], connections: ConnectionProfile[]): Account[] {
  const saved = new Set(connections.map((c) => c.id));
  const listed = new Set(accounts.map((a) => a.connectionId));
  const missing = known.filter((a) => a.connectionId && saved.has(a.connectionId) && !listed.has(a.connectionId));
  return missing.length ? [...accounts, ...missing] : accounts;
}

/** What to remember: the accounts of the logins that are still saved. */
export function accountsToRemember(accounts: Account[], connections: ConnectionProfile[]): Account[] {
  const saved = new Set(connections.map((c) => c.id));
  return accounts.filter((a) => a.connectionId && saved.has(a.connectionId));
}
