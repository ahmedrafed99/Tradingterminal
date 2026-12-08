import {
  getAdapter, setAdapter, removeAdapter, isConnected, listConnected,
  registerAccountConnection, unregisterConnectionAccounts, connectionKey,
} from '../adapters/registry';
import { createAdapter } from '../adapters/factory';
import { realtimeService } from './realtimeService';
import { bracketEngine } from './bracketEngine';
import { enforceLockouts } from './lockoutService';
import { findProfile, readProfiles, upsertProfile, usersWithLogins } from './credentialStore';
import { hasHeldTargets } from '../adapters/hyperliquid/deferredTargets';
import { HL_NETWORKS, hyperliquidExchangeFor } from '../adapters/hyperliquid/networks';

/**
 * Connect one app user to a broker. The connection belongs to that user only.
 * Returns the connectionId. ProjectX (by username), Hyperliquid (by wallet) and OKX (by user id)
 * allow several logins side by side. Without credentials, `savedId` names the saved login to reconnect.
 */
export async function connectBroker(
  userId: number,
  requested: string,
  credentials: Record<string, string>,
  savedId?: string,
): Promise<string> {
  const exchange = hyperliquidExchangeFor(requested, credentials);
  const reconnecting = Object.keys(credentials).length === 0;
  const loginId = exchange === 'projectx' ? (credentials['username'] ?? savedId ?? exchange) : (savedId ?? exchange);

  const adapter = enforceLockouts(userId, createAdapter(exchange));
  // No credentials given = reconnect with the login the server saved earlier
  const saved = findProfile(userId, loginId);
  let login = reconnecting ? saved?.secrets ?? credentials : credentials;
  // Keep the user's name for the connection. A new login of a multi-login broker may be another account.
  if (saved?.label && !login['label'] && (reconnecting || !adapter.auth.accountKey)) login = { ...login, label: saved.label };
  await adapter.auth.connect({ exchange, credentials: login, baseUrl: login['baseUrl'] });
  const key = adapter.auth.accountKey?.();
  const connectionId = !key ? loginId
    : reconnecting && savedId ? savedId
      : knownConnectionId(userId, exchange, key, login) ?? `${exchange}:${key}`;
  if (isConnected(userId, connectionId)) getAdapter(userId, connectionId).auth.disconnect();
  setAdapter(userId, connectionId, adapter);
  setSignedOut(userId, connectionId, false);

  adapter.auth.onLoginChange?.((secrets) => {
    try {
      upsertProfile(userId, { id: connectionId, userName: connectionId, apiKey: '', exchange, label: secrets['label'] ?? findProfile(userId, connectionId)?.label, secrets });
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
        const hubKey = connectionKey(userId, connectionId);
        realtimeService.registerConnectionAccounts(hubKey, accountIds);
        realtimeService.connect(hubKey, rtCreds.token, rtCreds.rtcBaseUrl).catch((err) => {
          console.error('[broker] realtime connect failed:', err instanceof Error ? err.message : err);
        });
      }
      // Brackets managed before a restart or a disconnect pick up from here
      bracketEngine.resume(userId);
    } catch (err) {
      console.warn('[broker] account registration failed (non-fatal):', err instanceof Error ? err.message : err);
    }
  }
  if (exchange !== 'projectx') {
    // Route each of the broker's accounts to this connection
    const accountsData = await adapter.accounts.list() as { accounts?: { id: number | string }[] };
    for (const a of accountsData.accounts ?? []) registerAccountConnection(userId, String(a.id), connectionId);
  }
  return connectionId;
}

/** Give a connection the user's own name; empty goes back to the default one. */
export function renameConnection(userId: number, connectionId: string, name: string): void {
  if (isConnected(userId, connectionId)) getAdapter(userId, connectionId).auth.setLabel?.(name);
  const profile = findProfile(userId, connectionId);
  if (!profile) return; // a login that wasn't saved
  const { label: _old, ...secrets } = profile.secrets ?? {};
  upsertProfile(userId, {
    ...profile,
    label: name || undefined,
    ...(profile.secrets ? { secrets: name ? { ...secrets, label: name } : secrets } : {}),
  });
}

/** Remember on the saved login whether the user disconnected it. */
function setSignedOut(userId: number, connectionId: string, disconnected: boolean): void {
  try {
    const profile = findProfile(userId, connectionId);
    if (profile && !!profile.disconnected !== disconnected) upsertProfile(userId, { ...profile, disconnected });
  } catch (err) {
    console.warn('[broker] could not update the saved login:', err instanceof Error ? err.message : err);
  }
}

/** The id an account already goes by, so signing in to it again replaces it. */
function knownConnectionId(userId: number, exchange: string, key: string, login: Record<string, string>): string | undefined {
  const live = listConnected(userId).find((id) => {
    const a = getAdapter(userId, id);
    return a.name === exchange && a.auth.accountKey?.() === key;
  });
  return live ?? readProfiles(userId).find((p) =>
    p.exchange === exchange && (p.secrets?.['wallet'] === key || (!!login['privateKey'] && p.secrets?.['privateKey'] === login['privateKey'])))?.id;
}

const RESUME_RETRY_MS = 30_000;

/**
 * After a restart nobody may open the app for a while, so reconnect the saved Hyperliquid
 * logins when take profits are still waiting for their entry to fill.
 */
export async function resumeHeldTargets(): Promise<void> {
  if (!hasHeldTargets()) return;
  let failed = false;
  for (const userId of usersWithLogins()) {
    // Reading first moves an old testnet login to its own id
    for (const profile of readProfiles(userId)) {
      const network = HL_NETWORKS.find((n) => n.id === profile.exchange);
      if (!network || profile.disconnected || isConnected(userId, profile.id)) continue;
      try {
        await connectBroker(userId, network.id, {}, profile.id);
        console.log(`[broker] reconnected ${network.label} for waiting take profits`);
      } catch (err) {
        failed = true;
        console.warn(`[broker] could not reconnect ${network.label}, retrying:`, err instanceof Error ? err.message : err);
      }
    }
  }
  if (failed) setTimeout(() => { resumeHeldTargets().catch(() => {}); }, RESUME_RETRY_MS).unref();
}

/**
 * Same after a restart for TopstepX brackets still being managed: sign those users back in.
 */
export async function resumeBrackets(): Promise<void> {
  let failed = false;
  for (const userId of bracketEngine.usersWaiting()) {
    for (const profile of readProfiles(userId)) {
      if ((profile.exchange ?? 'projectx') !== 'projectx' || profile.disconnected || isConnected(userId, profile.userName)) continue;
      try {
        await connectBroker(userId, 'projectx', {
          username: profile.userName,
          apiKey: profile.apiKey,
          ...(profile.baseUrl ? { baseUrl: profile.baseUrl } : {}),
        });
        console.log('[broker] reconnected TopstepX for managed brackets');
      } catch (err) {
        failed = true;
        console.warn('[broker] could not reconnect TopstepX, retrying:', err instanceof Error ? err.message : err);
      }
    }
  }
  if (failed) setTimeout(() => { resumeBrackets().catch(() => {}); }, RESUME_RETRY_MS).unref();
}

/** Disconnect one of a user's broker connections, or all of them when `connectionId` is omitted. */
export function disconnectBroker(userId: number, connectionId?: string): string[] {
  const ids = connectionId ? [connectionId] : listConnected(userId);
  for (const id of ids) {
    if (isConnected(userId, id)) getAdapter(userId, id).auth.disconnect();
    unregisterConnectionAccounts(userId, id);
    removeAdapter(userId, id);
    setSignedOut(userId, id, true);
    // Tears down only this connection's user hub; the shared market hub stays up for others
    realtimeService.disconnectUser(connectionKey(userId, id)).catch(() => {});
  }
  return ids;
}
