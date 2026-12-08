import { useEffect } from 'react';
import { useStore } from '../store/useStore';
import { accountsToRemember, withKnownAccounts } from '../utils/knownAccounts';

/** Keeps the accounts of a broker that can't answer in the account list. */
export function useKnownAccounts(): void {
  const accounts = useStore((s) => s.accounts);
  const connections = useStore((s) => s.connections);
  const loaded = useStore((s) => s.connectionsLoaded);

  useEffect(() => {
    const { knownAccounts, setAccounts, setKnownAccounts } = useStore.getState();
    const all = withKnownAccounts(accounts, knownAccounts, connections);
    if (all !== accounts) { setAccounts(all); return; }
    // Only once every saved login is listed, so none is forgotten while still loading
    if (!loaded || connections.length === 0 || accounts.length === 0) return;
    const next = accountsToRemember(accounts, connections);
    if (JSON.stringify(next) !== JSON.stringify(knownAccounts)) setKnownAccounts(next);
  }, [accounts, connections, loaded]);
}
