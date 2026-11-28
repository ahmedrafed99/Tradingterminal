import { Router } from 'express';
import * as fs from 'fs';
import * as path from 'path';
import { z } from 'zod';
import { validateBody } from '../validate';
import { getIdentityDb } from '../identity/db';
import { encryptSecret, decryptSecret, decryptLegacy } from '../identity/secretBox';
import { getOwnerUserId } from '../identity/admin';
import { userIdOf } from '../identity/session';

/**
 * Saved broker logins (mounted behind requireUser). Each user sees and edits only
 * their own profiles; every profile is encrypted at rest with CREDENTIALS_KEY.
 */
const router = Router();

const DATA_DIR = path.resolve(__dirname, '../../data');
const LEGACY_FILE = path.join(DATA_DIR, '.credentials.enc');
const DEFAULT_BASE_URL = 'https://api.topstepx.com';

const ProfileSchema = z.object({
  id: z.string().min(1).max(200),
  userName: z.string().max(200),
  apiKey: z.string().max(2000),
  baseUrl: z.string().max(500).optional(),
  label: z.string().max(200).optional(),
});
type CredentialProfile = z.infer<typeof ProfileSchema>;

/** Most saved profiles one user may keep. */
const MAX_PROFILES_PER_USER = 20;

function readProfiles(userId: number): CredentialProfile[] {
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

function upsertProfile(userId: number, profile: CredentialProfile): void {
  getIdentityDb().prepare(
    `INSERT INTO broker_credentials (user_id, profile_id, data, updated_at) VALUES (?, ?, ?, ?)
     ON CONFLICT (user_id, profile_id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at`,
  ).run(userId, profile.id, encryptSecret(JSON.stringify(profile)), Date.now());
}

/**
 * One-time move of the pre-accounts local file (`data/.credentials.enc`) into the
 * owner admin's account. Nobody else can ever read it.
 */
function importLegacyFile(userId: number): void {
  if (userId !== getOwnerUserId() || !fs.existsSync(LEGACY_FILE)) return;
  try {
    const data = JSON.parse(decryptLegacy(fs.readFileSync(LEGACY_FILE, 'utf-8'))) as unknown;
    const list: CredentialProfile[] = Array.isArray(data)
      ? data as CredentialProfile[]
      : (data && typeof data === 'object' && (data as { userName?: string }).userName)
        ? [{ id: (data as { userName: string }).userName, userName: (data as { userName: string }).userName, apiKey: (data as { apiKey?: string }).apiKey ?? '', baseUrl: DEFAULT_BASE_URL }]
        : [];
    for (const p of list) upsertProfile(userId, p);
    fs.renameSync(LEGACY_FILE, `${LEGACY_FILE}.imported`);
    console.log(`[credentials] imported ${list.length} legacy profile(s) into the owner account`);
  } catch (err) {
    console.warn('[credentials] legacy file import failed:', err instanceof Error ? err.message : err);
  }
}

// GET /credentials — the caller's profiles
router.get('/', (req, res) => {
  try {
    const userId = userIdOf(req);
    importLegacyFile(userId);
    res.json({ success: true, data: readProfiles(userId) });
  } catch (err: unknown) {
    console.error('[credentials] read failed:', err instanceof Error ? err.message : err);
    res.status(500).json({ success: false, errorMessage: 'Could not load saved logins' });
  }
});

// PUT /credentials/:id — upsert one of the caller's profiles
router.put('/:id', validateBody(ProfileSchema), (req, res) => {
  try {
    const userId = userIdOf(req);
    const profile = { ...(req.body as CredentialProfile), id: req.params['id'] };
    const exists = getIdentityDb()
      .prepare('SELECT 1 FROM broker_credentials WHERE user_id = ? AND profile_id = ?')
      .get(userId, profile.id);
    if (!exists) {
      const { n } = getIdentityDb()
        .prepare('SELECT COUNT(*) AS n FROM broker_credentials WHERE user_id = ?')
        .get(userId) as { n: number };
      if (n >= MAX_PROFILES_PER_USER) {
        res.status(400).json({ success: false, errorMessage: `You can save up to ${MAX_PROFILES_PER_USER} logins` });
        return;
      }
    }
    upsertProfile(userId, profile);
    res.json({ success: true });
  } catch (err: unknown) {
    console.error('[credentials] save failed:', err instanceof Error ? err.message : err);
    res.status(500).json({ success: false, errorMessage: 'Could not save the login' });
  }
});

// DELETE /credentials/:id — remove one of the caller's profiles
router.delete('/:id', (req, res) => {
  getIdentityDb()
    .prepare('DELETE FROM broker_credentials WHERE user_id = ? AND profile_id = ?')
    .run(userIdOf(req), req.params['id']);
  res.json({ success: true });
});

// DELETE /credentials — remove all of the caller's profiles
router.delete('/', (req, res) => {
  getIdentityDb().prepare('DELETE FROM broker_credentials WHERE user_id = ?').run(userIdOf(req));
  res.json({ success: true });
});

export default router;
