import { getIdentityDb } from '../identity/db';
import { encryptSecret, decryptSecret } from '../identity/secretBox';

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
  /** Server-only login data (e.g. OAuth tokens) — never sent to the browser. */
  secrets?: Record<string, string>;
}

export function readProfiles(userId: number): CredentialProfile[] {
  const rows = getIdentityDb()
    .prepare('SELECT data FROM broker_credentials WHERE user_id = ? ORDER BY updated_at')
    .all(userId) as { data: string }[];
  const out: CredentialProfile[] = [];
  for (const r of rows) {
    try { out.push(JSON.parse(decryptSecret(r.data)) as CredentialProfile); }
    catch { console.warn('[credentials] could not decrypt a saved profile (was CREDENTIALS_KEY changed?)'); }
  }
  return out;
}

/** Users who saved a login under this profile id. */
export function usersWithProfile(profileId: string): number[] {
  const rows = getIdentityDb()
    .prepare('SELECT user_id FROM broker_credentials WHERE profile_id = ?')
    .all(profileId) as { user_id: number }[];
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
