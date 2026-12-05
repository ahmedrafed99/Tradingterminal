import { getIdentityDb } from '../identity/db';
import { encryptSecret, decryptSecret } from '../identity/secretBox';
import { hyperliquidExchangeFor } from '../adapters/hyperliquid/networks';

/**
 * Saved broker logins, one row per user and profile, encrypted at rest with CREDENTIALS_KEY.
 */
export interface CredentialProfile {
  id: string;
  userName: string;
  apiKey: string;
  baseUrl?: string;
  label?: string;
  /** Broker the login belongs to; missing = projectx. */
  exchange?: string;
  /** The user pressed Disconnect: keep it listed, don't connect it on its own. */
  disconnected?: boolean;
  /** Server-only login data (e.g. OAuth tokens) — never sent to the browser. */
  secrets?: Record<string, string>;
}

export function readProfiles(userId: number): CredentialProfile[] {
  const rows = getIdentityDb()
    .prepare('SELECT data FROM broker_credentials WHERE user_id = ? ORDER BY updated_at')
    .all(userId) as { data: string }[];
  const out: CredentialProfile[] = [];
  for (const r of rows) {
    try { out.push(moveToOwnNetwork(userId, JSON.parse(decryptSecret(r.data)) as CredentialProfile)); }
    catch { console.warn('[credentials] could not decrypt a saved profile (was CREDENTIALS_KEY changed?)'); }
  }
  return out;
}

/** A testnet login saved under the live Hyperliquid id gets the testnet's own id. */
function moveToOwnNetwork(userId: number, profile: CredentialProfile): CredentialProfile {
  const id = hyperliquidExchangeFor(profile.id, profile.secrets ?? {});
  if (id === profile.id) return profile;
  const { isTestnet: _isTestnet, ...secrets } = profile.secrets!;
  const moved = { ...profile, id, userName: id, exchange: id, secrets };
  upsertProfile(userId, moved);
  getIdentityDb().prepare('DELETE FROM broker_credentials WHERE user_id = ? AND profile_id = ?').run(userId, profile.id);
  return moved;
}

/** Users who have saved any broker login. */
export function usersWithLogins(): number[] {
  const rows = getIdentityDb()
    .prepare('SELECT DISTINCT user_id FROM broker_credentials')
    .all() as { user_id: number }[];
  return rows.map((r) => r.user_id);
}

export function findProfile(userId: number, profileId: string): CredentialProfile | undefined {
  return readProfiles(userId).find((p) => p.id === profileId);
}

export function upsertProfile(userId: number, profile: CredentialProfile): void {
  getIdentityDb().prepare(
    `INSERT INTO broker_credentials (user_id, profile_id, data, updated_at) VALUES (?, ?, ?, ?)
     ON CONFLICT (user_id, profile_id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at`,
  ).run(userId, profile.id, encryptSecret(JSON.stringify(profile)), Date.now());
}
