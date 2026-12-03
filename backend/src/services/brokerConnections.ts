import {
  getAdapter, setAdapter, removeAdapter, isConnected, listConnected,
  registerAccountConnection, unregisterConnectionAccounts, connectionKey,
} from '../adapters/registry';
import { createAdapter } from '../adapters/factory';
import { realtimeService } from './realtimeService';
import { findProfile, upsertProfile } from './credentialStore';

/**
 * Connect one app user to a broker. The connection belongs to that user only.
 * Returns the connectionId (ProjectX: the broker username, so several logins can coexist).
 */
export async function connectBroker(
  userId: number,
  exchange: string,
  credentials: Record<string, string>,
): Promise<string> {
  const connectionId = exchange === 'projectx' ? (credentials['username'] ?? exchange) : exchange;

  const adapter = createAdapter(exchange);
  // No credentials given = reconnect with the login the server saved earlier
  const login = Object.keys(credentials).length > 0
    ? credentials
    : findProfile(userId, connectionId)?.secrets ?? credentials;
  await adapter.auth.connect({ exchange, credentials: login, baseUrl: login['baseUrl'] });
  if (isConnected(userId, connectionId)) getAdapter(userId, connectionId).auth.disconnect();
  setAdapter(userId, connectionId, adapter);

  adapter.auth.onLoginChange?.((secrets) => {
    try {
      upsertProfile(userId, { id: connectionId, userName: connectionId, apiKey: '', exchange, secrets });
    } catch (err) {
      console.warn('[broker] could not save the login:', err instanceof Error ? err.message : err);
    }
  });

  if (exchange === 'projectx') {
    try {
      const accountsData = await adapter.accounts.list() as { accounts?: { id: number | string }[] };
      const accountIds = (accountsData.accounts ?? []).map((a) => String(a.id));
      for (const aid of accountIds) registerAccountConnection(userId, aid, connectionId);
      // Register with realtimeService BEFORE starting its hub so the initial
      // subscription flush routes to the right user hub
      const rtCreds = adapter.auth.getRealtimeCredentials?.();
      if (rtCreds) {
        const key = connectionKey(userId, connectionId);
        realtimeService.registerConnectionAccounts(key, accountIds);
        realtimeService.connect(key, rtCreds.token, rtCreds.rtcBaseUrl).catch((err) => {
          console.error('[broker] realtime connect failed:', err instanceof Error ? err.message : err);
        });
      }
    } catch (err) {
      console.warn('[broker] account registration failed (non-fatal):', err instanceof Error ? err.message : err);
    }
  }
  if (exchange === 'ctrader') {
    // Route each cTrader account (live and demo) to this connection
    const accountsData = await adapter.accounts.list() as { accounts?: { id: number | string }[] };
    for (const a of accountsData.accounts ?? []) registerAccountConnection(userId, String(a.id), connectionId);
  }
  return connectionId;
}

/** Disconnect one of a user's broker connections, or all of them when `connectionId` is omitted. */
export function disconnectBroker(userId: number, connectionId?: string): string[] {
  const ids = connectionId ? [connectionId] : listConnected(userId);
  for (const id of ids) {
    if (isConnected(userId, id)) getAdapter(userId, id).auth.disconnect();
    unregisterConnectionAccounts(userId, id);
    removeAdapter(userId, id);
    // Tears down only this connection's user hub; the shared market hub stays up for others
    realtimeService.disconnectUser(connectionKey(userId, id)).catch(() => {});
  }
  return ids;
}
