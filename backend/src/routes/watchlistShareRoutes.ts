import { Router, type Request, type Response } from 'express';
import crypto from 'crypto';
import { z } from 'zod';
import { validateBody } from '../validate';
import { getIdentityDb } from '../identity/db';
import { requireUser, type AuthedRequest } from '../identity/session';
import { sendToUser } from '../analyses/analysisEvents';
import { APP_URL, sendShareEmail, wantsInviteEmails } from '../analyses/inviteEmails';

/**
 * Shared watchlists (docs/shared/analyses/ → B. Watchlist sharing). Follow only: the owner's
 * list is mirrored here and followers see it change; nobody but the owner can change it.
 * Optionally carries the owner's Default drawings per symbol, view only.
 * Live events ride the analyses stream (GET /analyses/events).
 */
const router = Router();

const MAX_SYMBOLS = 500;
const MAX_FOLLOWERS = 50;
const MAX_DRAWINGS_PER_SYMBOL = 500;

router.use(requireUser);
const me = (req: Request) => (req as AuthedRequest).user;
const db = () => getIdentityDb();

/**
 * Ids: the server keys a shared list as '<owner id>:<list id>' (list ids repeat across accounts).
 * Owner calls use their own list id; followers use the full key (that's the id they're given).
 */
interface ListRow {
  id: string;
  owner_id: number;
  list_id: string;
  name: string;
  symbols: string;
  include_drawings: number;
  link_token: string;
  created_at: number;
  updated_at: number;
}

const getList = (id: string) => db().prepare('SELECT * FROM shared_watchlists WHERE id = ?').get(id) as ListRow | undefined;
const getOwned = (ownerId: number, listId: string) =>
  db().prepare('SELECT * FROM shared_watchlists WHERE owner_id = ? AND list_id = ?').get(ownerId, listId) as ListRow | undefined;
const followerIds = (id: string) =>
  (db().prepare('SELECT user_id FROM watchlist_followers WHERE watchlist_id = ?').all(id) as { user_id: number }[]).map((r) => r.user_id);
const isFollower = (id: string, userId: number) =>
  !!db().prepare('SELECT 1 FROM watchlist_followers WHERE watchlist_id = ? AND user_id = ?').get(id, userId);

/** What a follower sees. */
function followerView(r: ListRow) {
  const owner = db().prepare('SELECT email FROM users WHERE id = ?').get(r.owner_id) as { email: string } | undefined;
  return {
    id: r.id,
    name: r.name,
    symbols: JSON.parse(r.symbols),
    ownerId: r.owner_id,
    ownerEmail: owner?.email ?? 'someone',
    includeDrawings: !!r.include_drawings,
    updatedAt: r.updated_at,
  };
}

/** What the owner sees (who follows, pending invites, the link). */
function ownerView(r: ListRow) {
  return {
    id: r.list_id,
    name: r.name,
    includeDrawings: !!r.include_drawings,
    linkToken: r.link_token,
    followers: db()
      .prepare(
        `SELECT f.user_id AS userId, u.email, f.added_at AS addedAt FROM watchlist_followers f
         JOIN users u ON u.id = f.user_id WHERE f.watchlist_id = ? ORDER BY f.added_at`,
      )
      .all(r.id),
    invites: db().prepare('SELECT email FROM watchlist_invites WHERE watchlist_id = ? ORDER BY created_at').all(r.id),
    updatedAt: r.updated_at,
  };
}

/** Every symbol's shared drawings of one list. */
function drawingsOf(id: string): Record<string, unknown[]> {
  const rows = db().prepare('SELECT instrument_key, data FROM watchlist_drawings WHERE watchlist_id = ?').all(id) as { instrument_key: string; data: string }[];
  return Object.fromEntries(rows.map((r) => [r.instrument_key, JSON.parse(r.data)]));
}

/** Tells the owner's other tabs that followers / settings changed. */
function notifyOwner(r: ListRow): void {
  sendToUser(r.owner_id, 'watchlist.owner', ownerView(r));
}

/** Loads the caller's own shared list by their list id, or answers 404. */
function requireOwned(req: Request, res: Response): ListRow | null {
  const r = getOwned(me(req).id, req.params.id);
  if (!r) { res.status(404).json({ success: false, errorMessage: 'This list is no longer shared' }); return null; }
  return r;
}

function claimInvites(userId: number, email: string): void {
  const invites = db().prepare('SELECT watchlist_id FROM watchlist_invites WHERE email = ?').all(email.toLowerCase()) as { watchlist_id: string }[];
  if (invites.length === 0) return;
  const now = Date.now();
  db().transaction(() => {
    for (const inv of invites) {
      db().prepare('INSERT OR IGNORE INTO watchlist_followers (watchlist_id, user_id, added_at) VALUES (?, ?, ?)').run(inv.watchlist_id, userId, now);
    }
    db().prepare('DELETE FROM watchlist_invites WHERE email = ?').run(email.toLowerCase());
  })();
  for (const inv of invites) {
    const r = getList(inv.watchlist_id);
    if (r) notifyOwner(r);
  }
}

function sendFollowEmail(to: string, inviter: string, listName: string): void {
  sendShareEmail(
    to,
    `${inviter} shared a watchlist with you: ${listName}`,
    `${inviter} shared the watchlist "${listName}" with you. It stays in sync with theirs.\n\nOpen the app and find it in the Watchlist menu under Shared with me:\n${APP_URL}\n`,
  );
}

// ---------------------------------------------------------------------------

// GET /watchlists — lists I share and lists I follow
router.get('/', (req, res) => {
  const user = me(req);
  if (user.emailVerified) claimInvites(user.id, user.email);
  const owned = db().prepare('SELECT * FROM shared_watchlists WHERE owner_id = ?').all(user.id) as ListRow[];
  const following = db()
    .prepare('SELECT w.* FROM shared_watchlists w JOIN watchlist_followers f ON f.watchlist_id = w.id WHERE f.user_id = ?')
    .all(user.id) as ListRow[];
  res.json({ success: true, data: { owned: owned.map(ownerView), following: following.map(followerView) } });
});

const ContractSchema = z.record(z.string(), z.unknown());
const ShareSchema = z.object({
  name: z.string().trim().min(1).max(80),
  symbols: z.array(ContractSchema).max(MAX_SYMBOLS),
  includeDrawings: z.boolean(),
});

// POST /watchlists/:id/share — start sharing one of my lists (returns it as-is if already shared)
router.post('/:id/share', validateBody(ShareSchema), (req, res) => {
  const user = me(req);
  const body = req.body as z.infer<typeof ShareSchema>;
  const existing = getOwned(user.id, req.params.id);
  if (existing) { res.json({ success: true, data: ownerView(existing) }); return; }
  const now = Date.now();
  const key = `${user.id}:${req.params.id}`;
  db().prepare(
    `INSERT INTO shared_watchlists (id, owner_id, list_id, name, symbols, include_drawings, link_token, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(key, user.id, req.params.id, body.name, JSON.stringify(body.symbols), body.includeDrawings ? 1 : 0, crypto.randomBytes(18).toString('base64url'), now, now);
  res.json({ success: true, data: ownerView(getList(key)!) });
});

const PatchSchema = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  symbols: z.array(ContractSchema).max(MAX_SYMBOLS).optional(),
  includeDrawings: z.boolean().optional(),
});

// PATCH /watchlists/:id — the owner's list changed (name, symbols) or the drawings choice
router.patch('/:id', validateBody(PatchSchema), (req, res) => {
  const r = requireOwned(req, res);
  if (!r) return;
  const body = req.body as z.infer<typeof PatchSchema>;
  const now = Date.now();
  db().prepare(
    `UPDATE shared_watchlists SET name = COALESCE(?, name), symbols = COALESCE(?, symbols),
       include_drawings = COALESCE(?, include_drawings), updated_at = ? WHERE id = ?`,
  ).run(body.name ?? null, body.symbols ? JSON.stringify(body.symbols) : null, body.includeDrawings === undefined ? null : body.includeDrawings ? 1 : 0, now, r.id);
  if (body.includeDrawings === false) db().prepare('DELETE FROM watchlist_drawings WHERE watchlist_id = ?').run(r.id);
  const fresh = getList(r.id)!;
  for (const uid of followerIds(r.id)) sendToUser(uid, 'watchlist.updated', followerView(fresh));
  if (body.includeDrawings !== undefined) notifyOwner(fresh);
  res.json({ success: true, data: ownerView(fresh) });
});

const DrawingsSchema = z.object({
  /** Per instrument key: its full set of drawings (an empty array removes them). */
  byKey: z.record(z.string().min(1).max(200), z.array(z.record(z.string(), z.unknown())).max(MAX_DRAWINGS_PER_SYMBOL)),
});

// PUT /watchlists/:id/drawings — the owner's Default drawings changed on some symbols
router.put('/:id/drawings', validateBody(DrawingsSchema), (req, res) => {
  const r = requireOwned(req, res);
  if (!r) return;
  if (!r.include_drawings) { res.status(400).json({ success: false, errorMessage: 'This list is shared without drawings' }); return; }
  const { byKey } = req.body as z.infer<typeof DrawingsSchema>;
  const now = Date.now();
  db().transaction(() => {
    for (const [key, list] of Object.entries(byKey)) {
      if (list.length === 0) db().prepare('DELETE FROM watchlist_drawings WHERE watchlist_id = ? AND instrument_key = ?').run(r.id, key);
      else db().prepare(
        `INSERT INTO watchlist_drawings (watchlist_id, instrument_key, data, updated_at) VALUES (?, ?, ?, ?)
         ON CONFLICT (watchlist_id, instrument_key) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at`,
      ).run(r.id, key, JSON.stringify(list), now);
    }
  })();
  for (const uid of followerIds(r.id)) sendToUser(uid, 'watchlist.drawings', { id: r.id, byKey });
  res.json({ success: true });
});

// GET /watchlists/:id/drawings — owner or follower
router.get('/:id/drawings', (req, res) => {
  const r = getList(req.params.id);
  if (!r || (r.owner_id !== me(req).id && !isFollower(r.id, me(req).id))) {
    res.status(404).json({ success: false, errorMessage: 'This list is no longer shared with you' });
    return;
  }
  res.json({ success: true, data: r.include_drawings ? drawingsOf(r.id) : {} });
});

// DELETE /watchlists/:id — stop sharing (followers lose it; copies they made stay theirs)
router.delete('/:id', (req, res) => {
  const r = requireOwned(req, res);
  if (!r) return;
  const ids = followerIds(r.id);
  db().prepare('DELETE FROM shared_watchlists WHERE id = ?').run(r.id);
  for (const uid of ids) sendToUser(uid, 'watchlist.removed', { id: r.id, name: r.name, reason: 'stopped' });
  res.json({ success: true });
});

// ---------------------------------------------------------------------------
// Followers
// ---------------------------------------------------------------------------

const FollowerSchema = z.object({ email: z.string().trim().toLowerCase().email().max(200) });

// POST /watchlists/:id/followers — the owner adds someone by email
router.post('/:id/followers', validateBody(FollowerSchema), (req, res) => {
  const r = requireOwned(req, res);
  if (!r) return;
  const { email } = req.body as z.infer<typeof FollowerSchema>;
  const count = followerIds(r.id).length
    + (db().prepare('SELECT COUNT(*) AS n FROM watchlist_invites WHERE watchlist_id = ?').get(r.id) as { n: number }).n;
  if (count >= MAX_FOLLOWERS) { res.status(400).json({ success: false, errorMessage: `A list can be shared with up to ${MAX_FOLLOWERS} people` }); return; }
  const user = db().prepare('SELECT id FROM users WHERE email = ?').get(email) as { id: number } | undefined;
  if (user?.id === r.owner_id) { res.status(400).json({ success: false, errorMessage: 'That’s you' }); return; }
  const now = Date.now();
  if (user) {
    if (isFollower(r.id, user.id)) { res.status(400).json({ success: false, errorMessage: 'That person already has it' }); return; }
    db().prepare('INSERT INTO watchlist_followers (watchlist_id, user_id, added_at) VALUES (?, ?, ?)').run(r.id, user.id, now);
    sendToUser(user.id, 'watchlist.added', { list: followerView(r), from: me(req).email });
    if (wantsInviteEmails(user.id)) sendFollowEmail(email, me(req).email, r.name);
  } else {
    db().prepare('INSERT OR REPLACE INTO watchlist_invites (watchlist_id, email, created_at) VALUES (?, ?, ?)').run(r.id, email, now);
    sendFollowEmail(email, me(req).email, r.name);
  }
  res.json({ success: true, data: ownerView(r) });
});

router.delete('/:id/followers/:userId', (req, res) => {
  const r = requireOwned(req, res);
  if (!r) return;
  const target = Number(req.params.userId);
  db().prepare('DELETE FROM watchlist_followers WHERE watchlist_id = ? AND user_id = ?').run(r.id, target);
  sendToUser(target, 'watchlist.removed', { id: r.id, name: r.name, reason: 'removed' });
  res.json({ success: true, data: ownerView(r) });
});

router.delete('/:id/invites/:email', (req, res) => {
  const r = requireOwned(req, res);
  if (!r) return;
  db().prepare('DELETE FROM watchlist_invites WHERE watchlist_id = ? AND email = ?').run(r.id, req.params.email.toLowerCase());
  res.json({ success: true, data: ownerView(r) });
});

// POST /watchlists/follow/:token — anyone signed in with the link follows the list
router.post('/follow/:token', (req, res) => {
  const user = me(req);
  const r = db().prepare('SELECT * FROM shared_watchlists WHERE link_token = ?').get(req.params.token) as ListRow | undefined;
  if (!r) { res.status(404).json({ success: false, errorMessage: 'This link no longer works. The list may have stopped being shared.' }); return; }
  if (r.owner_id === user.id) { res.json({ success: true, data: followerView(r), own: true, listId: r.list_id }); return; }
  if (!isFollower(r.id, user.id)) {
    if (followerIds(r.id).length >= MAX_FOLLOWERS) { res.status(400).json({ success: false, errorMessage: 'This list has reached its limit of people' }); return; }
    db().prepare('INSERT INTO watchlist_followers (watchlist_id, user_id, added_at) VALUES (?, ?, ?)').run(r.id, user.id, Date.now());
    notifyOwner(r);
  }
  res.json({ success: true, data: followerView(r) });
});

// DELETE /watchlists/:id/follow — a follower stops following
router.delete('/:id/follow', (req, res) => {
  const r = getList(req.params.id);
  if (r) {
    db().prepare('DELETE FROM watchlist_followers WHERE watchlist_id = ? AND user_id = ?').run(r.id, me(req).id);
    notifyOwner(r);
  }
  res.json({ success: true });
});

export default router;
