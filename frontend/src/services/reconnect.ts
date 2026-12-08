/**
 * Bring one broker connection back. Settings, the chart message and the automatic
 * retry all go through here.
 */
import { useStore } from '../store/useStore';
import type { ConnectionProfile } from '../store/slices/connectionSlice';
import { credentialService } from './credentialService';
import { connectSavedProfile } from './savedLogin';
import { accountService } from './accountService';
import { resumeBrokerFeed } from './realtimeService';
import { brokerIdOf } from '../constants/brokers';

const inFlight = new Set<string>();

/** Never throws: the outcome is the connection's status and message. */
export async function reconnect(conn: ConnectionProfile): Promise<void> {
  if (inFlight.has(conn.id)) return;
  inFlight.add(conn.id);
  const { updateConnection, setAccounts } = useStore.getState();
  updateConnection(conn.id, { status: 'connecting', errorMessage: undefined });
  try {
    const saved = (await credentialService.loadAll()).find((p) => p.id === conn.id);
    if (!saved) throw new Error('Login wasn\'t saved. Remove it and add it again.');
    await connectSavedProfile(saved);
    resumeBrokerFeed(brokerIdOf(conn));
    updateConnection(conn.id, { status: 'connected', errorMessage: undefined });
    setAccounts(await accountService.searchAccounts());
  } catch (err) {
    updateConnection(conn.id, { status: 'error', errorMessage: err instanceof Error ? err.message : 'Failed' });
  } finally {
    inFlight.delete(conn.id);
  }
}
