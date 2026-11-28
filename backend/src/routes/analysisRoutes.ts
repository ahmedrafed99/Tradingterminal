import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { validateBody } from '../validate';
import { getIdentityDb } from '../identity/db';
import { requireUser, type AuthedRequest } from '../identity/session';
import { sendEmail } from '../identity/mailer';
import {
  canAddDrawing, canEditDrawing, canManage, canRename, getMembership,
  type AnalysisRole, type EditMode, type Membership,
} from '../analyses/analysisAccess';
import { addClient, sendToAnalysis, sendToUser } from '../analyses/analysisEvents';

/**
 * Shared analyses: members, roles, editing mode and live drawing sync.
 * Private analyses never reach these tables. See docs/shared/analyses/README.md.
 */
const router = Router();

const MAX_DRAWINGS = 500;
const MAX_MEMBERS = 20;
const APP_URL = process.env.APP_URL ?? 'http://localhost:5173';

router.use(requireUser);
const me = (req: Request) => (req as AuthedRequest).user;
const db = () => getIdentityDb();

interface AnalysisRow {
  id: string;
  owner_id: number;
  instrument_key: string;
  name: string;
  contract: string;
  edit_mode: EditMode;
  created_at: number;
  updated_at: number;
}

interface DrawingRow {
  id: string;
  analysis_id: string;
  author_id: number;
  data: string;
  version: number;
  updated_by: number;
  updated_at: number;
}

function toDrawing(r: DrawingRow) {
  return {
    id: r.id,
    analysisId: r.analysis_id,
    authorId: r.author_id,
    data: JSON.parse(r.data),
    version: r.version,
    updatedBy: r.updated_by,
    updatedAt: r.updated_at,
  };
}

/** Full analysis as one member sees it (members, pending invites, their role). */
function analysisView(id: string, userId: number) {
  const a = db().prepare('SELECT * FROM analyses WHERE id = ?').get(id) as AnalysisRow | undefined;
  if (!a) return null;
  const members = db()
    .prepare(
      `SELECT m.user_id AS userId, u.email, m.role, m.added_at AS addedAt FROM analysis_members m
       JOIN users u ON u.id = m.user_id WHERE m.analysis_id = ? ORDER BY m.added_at`,
    )
    .all(id) as { userId: number; email: string; role: AnalysisRole; addedAt: number }[];
  const myRole = members.find((m) => m.userId === userId)?.role ?? null;
  const invites = myRole === 'owner'
    ? db().prepare('SELECT email, role FROM analysis_invites WHERE analysis_id = ? ORDER BY created_at').all(id)
    : [];
  return {
    id: a.id,
    ownerId: a.owner_id,
    instrumentKey: a.instrument_key,
    name: a.name,
    contract: JSON.parse(a.contract),
    editMode: a.edit_mode,
    createdAt: a.created_at,
    updatedAt: a.updated_at,
    myRole,
    members,
    invites,
  };
}

/** Tells every member that the analysis (name, mode, members) changed; each gets their own view. */
function broadcastAnalysis(id: string, event: 'analysis.updated' | 'members.changed' = 'analysis.updated'): void {
  const ids = (db().prepare('SELECT user_id FROM analysis_members WHERE analysis_id = ?').all(id) as { user_id: number }[]).map((r) => r.user_id);
  for (const uid of ids) sendToUser(uid, event, analysisView(id, uid));
}

/** Loads the caller's membership or answers 404/403. */
function requireMember(req: Request, res: Response, check?: (m: Membership) => boolean, deniedMessage?: string): Membership | null {
  const m = getMembership(req.params.id, me(req).id);
  if (!m) {
    res.status(404).json({ success: false, errorMessage: 'This analysis no longer exists or you no longer have access' });
    return null;
  }
  if (check && !check(m)) {
    res.status(403).json({ success: false, errorMessage: deniedMessage ?? "You don't have permission to do that" });
    return null;
  }
  return m;
}

/** Turns invites sent to this person's email into memberships (they may have signed up since). */
function claimInvites(userId: number, email: string): void {
  const invites = db().prepare('SELECT analysis_id, role FROM analysis_invites WHERE email = ?').all(email.toLowerCase()) as { analysis_id: string; role: AnalysisRole }[];
  if (invites.length === 0) return;
  const now = Date.now();
  const tx = db().transaction(() => {
    for (const inv of invites) {
      db().prepare('INSERT OR IGNORE INTO analysis_members (analysis_id, user_id, role, added_at) VALUES (?, ?, ?, ?)').run(inv.analysis_id, userId, inv.role, now);
    }
    db().prepare('DELETE FROM analysis_invites WHERE email = ?').run(email.toLowerCase());
  });
  tx();
  for (const inv of invites) broadcastAnalysis(inv.analysis_id, 'members.changed');
}

/** Whether this user wants invite emails (Settings → "Email me when someone shares an analysis"). */
function wantsInviteEmails(userId: number): boolean {
  const row = db().prepare('SELECT data FROM user_settings WHERE user_id = ?').get(userId) as { data: string } | undefined;
  if (!row) return true;
  try {
    return JSON.parse(row.data).analysisInviteEmails !== false;
  } catch {
    return true;
  }
}

function sendInviteEmail(to: string, inviter: string, analysisName: string, role: AnalysisRole): void {
  const link = APP_URL;
  sendEmail({
    to,
    subject: `${inviter} shared an analysis with you: ${analysisName}`,
    text: `${inviter} invited you to "${analysisName}" as ${role === 'editor' ? 'an editor' : 'a viewer'}.\n\nOpen the app and find it under Analyses → Shared with me:\n${link}\n`,
    link,
  }).catch((err) => console.warn('[analyses] invite email failed:', err instanceof Error ? err.message : err));
}

function sendBatchInviteEmail(to: string, inviter: string, names: string[], role: AnalysisRole): void {
  if (names.length === 1) { sendInviteEmail(to, inviter, names[0], role); return; }
  const link = APP_URL;
  const list = names.slice(0, 20).map((n) => `  • ${n}`).join('\n') + (names.length > 20 ? `\n  … and ${names.length - 20} more` : '');
  sendEmail({
    to,
    subject: `${inviter} shared ${names.length} analyses with you`,
    text: `${inviter} invited you to ${names.length} analyses as ${role === 'editor' ? 'an editor' : 'a viewer'}:\n\n${list}\n\nOpen the app and find them under Analyses → Shared with me:\n${link}\n`,
    link,
  }).catch((err) => console.warn('[analyses] invite email failed:', err instanceof Error ? err.message : err));
}

// ---------------------------------------------------------------------------
// Live stream
// ---------------------------------------------------------------------------

// GET /analyses/events — this user's live stream for every shared analysis they're in
router.get('/events', (req, res) => {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    Connection: 'keep-alive',
  });
  res.write('event: ready\ndata: {}\n\n');
  addClient(me(req).id, res);
});

// ---------------------------------------------------------------------------
// Analyses
// ---------------------------------------------------------------------------

// GET /analyses — shared analyses the caller is in
router.get('/', (req, res) => {
  const user = me(req);
  // Only a confirmed address can claim invites sent to it (else anyone could sign up with that email)
  if (user.emailVerified) claimInvites(user.id, user.email);
  const ids = db().prepare('SELECT analysis_id FROM analysis_members WHERE user_id = ?').all(user.id) as { analysis_id: string }[];
  res.json({ success: true, data: ids.map((r) => analysisView(r.analysis_id, user.id)).filter(Boolean) });
});

// POST /analyses/:id/share — turn a private analysis into a shared one (the caller becomes owner)
const ShareSchema = z.object({
  name: z.string().trim().min(1).max(80),
  instrumentKey: z.string().min(1).max(200),
  contract: z.record(z.string(), z.unknown()),
  drawings: z.array(z.record(z.string(), z.unknown())).max(MAX_DRAWINGS),
  /** When the private analysis was created, so list order doesn't jump on sharing. */
  createdAt: z.number().int().positive().optional(),
});

router.post('/:id/share', validateBody(ShareSchema), (req, res) => {
  const user = me(req);
  const body = req.body as z.infer<typeof ShareSchema>;
  const existing = db().prepare('SELECT owner_id FROM analyses WHERE id = ?').get(req.params.id) as { owner_id: number } | undefined;
  if (existing) {
    if (existing.owner_id !== user.id) { res.status(409).json({ success: false, errorMessage: 'This analysis is already shared by someone else' }); return; }
    res.json({ success: true, data: analysisView(req.params.id, user.id) });
    return;
  }
  const now = Date.now();
  const tx = db().transaction(() => {
    db().prepare(
      `INSERT INTO analyses (id, owner_id, instrument_key, name, contract, edit_mode, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 'all', ?, ?)`,
    ).run(req.params.id, user.id, body.instrumentKey, body.name, JSON.stringify(body.contract), Math.min(body.createdAt ?? now, now), now);
    db().prepare('INSERT INTO analysis_members (analysis_id, user_id, role, added_at) VALUES (?, ?, ?, ?)').run(req.params.id, user.id, 'owner', now);
    const insert = db().prepare(
      `INSERT INTO analysis_drawings (id, analysis_id, author_id, data, version, updated_by, updated_at)
       VALUES (?, ?, ?, ?, 1, ?, ?)`,
    );
    for (const d of body.drawings) {
      if (typeof d.id !== 'string') continue;
      insert.run(d.id, req.params.id, user.id, JSON.stringify(d), user.id, now);
    }
  });
  tx();
  res.json({ success: true, data: analysisView(req.params.id, user.id) });
});

// PATCH /analyses/:id — rename (owner, editors) / editing mode (owner)
const PatchSchema = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  editMode: z.enum(['all', 'own']).optional(),
});

router.patch('/:id', validateBody(PatchSchema), (req, res) => {
  const body = req.body as z.infer<typeof PatchSchema>;
  const m = requireMember(req, res);
  if (!m) return;
  if (body.name !== undefined && !canRename(m)) { res.status(403).json({ success: false, errorMessage: 'Viewers can’t rename' }); return; }
  if (body.editMode !== undefined && !canManage(m)) { res.status(403).json({ success: false, errorMessage: 'Only the owner can change who edits what' }); return; }
  const now = Date.now();
  if (body.name !== undefined) db().prepare('UPDATE analyses SET name = ?, updated_at = ? WHERE id = ?').run(body.name, now, req.params.id);
  if (body.editMode !== undefined) db().prepare('UPDATE analyses SET edit_mode = ?, updated_at = ? WHERE id = ?').run(body.editMode, now, req.params.id);
  broadcastAnalysis(req.params.id);
  res.json({ success: true, data: analysisView(req.params.id, me(req).id) });
});

// DELETE /analyses/:id — owner deletes it for everyone
router.delete('/:id', (req, res) => {
  if (!requireMember(req, res, canManage, 'Only the owner can delete this analysis')) return;
  const ids = (db().prepare('SELECT user_id FROM analysis_members WHERE analysis_id = ?').all(req.params.id) as { user_id: number }[]).map((r) => r.user_id);
  db().prepare('DELETE FROM analyses WHERE id = ?').run(req.params.id);
  for (const uid of ids) sendToUser(uid, 'access.removed', { analysisId: req.params.id, reason: 'deleted' });
  res.json({ success: true });
});

// POST /analyses/:id/leave — a non-owner leaves
router.post('/:id/leave', (req, res) => {
  const m = requireMember(req, res, (x) => x.role !== 'owner', 'The owner can’t leave; delete the analysis instead');
  if (!m) return;
  db().prepare('DELETE FROM analysis_members WHERE analysis_id = ? AND user_id = ?').run(req.params.id, me(req).id);
  sendToUser(me(req).id, 'access.removed', { analysisId: req.params.id, reason: 'left' });
  broadcastAnalysis(req.params.id, 'members.changed');
  res.json({ success: true });
});

// ---------------------------------------------------------------------------
// Members (owner only)
// ---------------------------------------------------------------------------

const MemberSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(200),
  role: z.enum(['editor', 'viewer']),
});

router.post('/:id/members', validateBody(MemberSchema), (req, res) => {
  if (!requireMember(req, res, canManage, 'Only the owner can invite people')) return;
  const { email, role } = req.body as z.infer<typeof MemberSchema>;
  const id = req.params.id;
  const count = (db().prepare('SELECT COUNT(*) AS n FROM analysis_members WHERE analysis_id = ?').get(id) as { n: number }).n
    + (db().prepare('SELECT COUNT(*) AS n FROM analysis_invites WHERE analysis_id = ?').get(id) as { n: number }).n;
  if (count >= MAX_MEMBERS) { res.status(400).json({ success: false, errorMessage: `An analysis can have up to ${MAX_MEMBERS} people` }); return; }

  const name = (db().prepare('SELECT name FROM analyses WHERE id = ?').get(id) as { name: string }).name;
  const user = db().prepare('SELECT id FROM users WHERE email = ?').get(email) as { id: number } | undefined;
  const now = Date.now();
  if (user) {
    if (getMembership(id, user.id)) { res.status(400).json({ success: false, errorMessage: 'That person already has access' }); return; }
    db().prepare('INSERT INTO analysis_members (analysis_id, user_id, role, added_at) VALUES (?, ?, ?, ?)').run(id, user.id, role, now);
    sendToUser(user.id, 'invited', analysisView(id, user.id));
    if (wantsInviteEmails(user.id)) sendInviteEmail(email, me(req).email, name, role);
  } else {
    db().prepare('INSERT OR REPLACE INTO analysis_invites (analysis_id, email, role, created_at) VALUES (?, ?, ?, ?)').run(id, email, role, now);
    sendInviteEmail(email, me(req).email, name, role);
  }
  broadcastAnalysis(id, 'members.changed');
  res.json({ success: true, data: analysisView(id, me(req).id) });
});

// POST /analyses/members/batch — invite one person to several of the caller's analyses at once.
// They get one notice and one email listing them all. Analyses they already have are left as they are.
const BatchMemberSchema = MemberSchema.extend({ analysisIds: z.array(z.string().min(1).max(100)).min(1).max(200) });

router.post('/members/batch', validateBody(BatchMemberSchema), (req, res) => {
  const owner = me(req);
  const { email, role, analysisIds } = req.body as z.infer<typeof BatchMemberSchema>;
  const owned = analysisIds.filter((id) => canManage(getMembership(id, owner.id)));
  if (owned.length === 0) { res.status(403).json({ success: false, errorMessage: 'You can only share analyses you own' }); return; }
  const user = db().prepare('SELECT id FROM users WHERE email = ?').get(email) as { id: number } | undefined;
  if (user?.id === owner.id) { res.status(400).json({ success: false, errorMessage: 'That’s you' }); return; }

  const now = Date.now();
  const added: string[] = [];
  const full: string[] = [];
  const tx = db().transaction(() => {
    for (const id of owned) {
      if (user && getMembership(id, user.id)) continue;
      const count = (db().prepare('SELECT COUNT(*) AS n FROM analysis_members WHERE analysis_id = ?').get(id) as { n: number }).n
        + (db().prepare('SELECT COUNT(*) AS n FROM analysis_invites WHERE analysis_id = ?').get(id) as { n: number }).n;
      if (count >= MAX_MEMBERS) { full.push(id); continue; }
      if (user) db().prepare('INSERT INTO analysis_members (analysis_id, user_id, role, added_at) VALUES (?, ?, ?, ?)').run(id, user.id, role, now);
      else db().prepare('INSERT OR REPLACE INTO analysis_invites (analysis_id, email, role, created_at) VALUES (?, ?, ?, ?)').run(id, email, role, now);
      added.push(id);
    }
  });
  tx();

  if (added.length > 0) {
    const names = added.map((id) => (db().prepare('SELECT name FROM analyses WHERE id = ?').get(id) as { name: string }).name);
    if (user) sendToUser(user.id, 'invited.batch', { from: owner.email, analyses: added.map((id) => analysisView(id, user.id)) });
    if (!user || wantsInviteEmails(user.id)) sendBatchInviteEmail(email, owner.email, names, role);
    for (const id of added) broadcastAnalysis(id, 'members.changed');
  }
  res.json({
    success: true,
    data: owned.map((id) => analysisView(id, owner.id)),
    added: added.length,
    skipped: owned.length - added.length - full.length,
    full: full.length,
  });
});

// DELETE /analyses/members/:userId/all — remove one person from every analysis the caller owns
router.delete('/members/:userId/all', (req, res) => {
  const owner = me(req);
  const target = Number(req.params.userId);
  if (!Number.isInteger(target) || target === owner.id) { res.status(400).json({ success: false, errorMessage: 'Pick someone else' }); return; }
  const ids = (db().prepare(
    `SELECT m.analysis_id FROM analysis_members m JOIN analyses a ON a.id = m.analysis_id
     WHERE a.owner_id = ? AND m.user_id = ?`,
  ).all(owner.id, target) as { analysis_id: string }[]).map((r) => r.analysis_id);
  db().transaction(() => {
    for (const id of ids) db().prepare('DELETE FROM analysis_members WHERE analysis_id = ? AND user_id = ?').run(id, target);
  })();
  for (const id of ids) {
    sendToUser(target, 'access.removed', { analysisId: id, reason: 'removed' });
    broadcastAnalysis(id, 'members.changed');
  }
  res.json({ success: true, data: ids.map((id) => analysisView(id, owner.id)), removed: ids.length });
});

const RoleSchema = z.object({ role: z.enum(['editor', 'viewer']) });

router.patch('/:id/members/:userId', validateBody(RoleSchema), (req, res) => {
  if (!requireMember(req, res, canManage, 'Only the owner can change roles')) return;
  const target = Number(req.params.userId);
  if (target === me(req).id) { res.status(400).json({ success: false, errorMessage: 'The owner’s role can’t change' }); return; }
  db().prepare('UPDATE analysis_members SET role = ? WHERE analysis_id = ? AND user_id = ? AND role != ?').run((req.body as { role: string }).role, req.params.id, target, 'owner');
  broadcastAnalysis(req.params.id, 'members.changed');
  res.json({ success: true, data: analysisView(req.params.id, me(req).id) });
});

router.delete('/:id/members/:userId', (req, res) => {
  if (!requireMember(req, res, canManage, 'Only the owner can remove people')) return;
  const target = Number(req.params.userId);
  if (target === me(req).id) { res.status(400).json({ success: false, errorMessage: 'The owner can’t be removed' }); return; }
  db().prepare('DELETE FROM analysis_members WHERE analysis_id = ? AND user_id = ?').run(req.params.id, target);
  sendToUser(target, 'access.removed', { analysisId: req.params.id, reason: 'removed' });
  broadcastAnalysis(req.params.id, 'members.changed');
  res.json({ success: true, data: analysisView(req.params.id, me(req).id) });
});

router.delete('/:id/invites/:email', (req, res) => {
  if (!requireMember(req, res, canManage, 'Only the owner can cancel invites')) return;
  db().prepare('DELETE FROM analysis_invites WHERE analysis_id = ? AND email = ?').run(req.params.id, req.params.email.toLowerCase());
  res.json({ success: true, data: analysisView(req.params.id, me(req).id) });
});

// ---------------------------------------------------------------------------
// Drawings
// ---------------------------------------------------------------------------

router.get('/:id/drawings', (req, res) => {
  if (!requireMember(req, res)) return;
  const rows = db().prepare('SELECT * FROM analysis_drawings WHERE analysis_id = ? AND deleted_at IS NULL').all(req.params.id) as DrawingRow[];
  res.json({ success: true, data: rows.map(toDrawing) });
});

const DrawingSchema = z.object({ data: z.record(z.string(), z.unknown()) });

// PUT /analyses/:id/drawings/:drawingId — create or change one drawing
router.put('/:id/drawings/:drawingId', validateBody(DrawingSchema), (req, res) => {
  const user = me(req);
  const m = requireMember(req, res);
  if (!m) return;
  const { id, drawingId } = req.params;
  const existing = db().prepare('SELECT * FROM analysis_drawings WHERE analysis_id = ? AND id = ?').get(id, drawingId) as (DrawingRow & { deleted_at: number | null }) | undefined;
  const live = existing && existing.deleted_at == null;

  if (live ? !canEditDrawing(m, user.id, existing!.author_id) : !canAddDrawing(m)) {
    res.status(403).json({
      success: false,
      errorMessage: m.role === 'viewer' ? 'You can only view this analysis' : 'Only its author can change this drawing',
    });
    return;
  }
  if (!live) {
    const n = (db().prepare('SELECT COUNT(*) AS n FROM analysis_drawings WHERE analysis_id = ? AND deleted_at IS NULL').get(id) as { n: number }).n;
    if (n >= MAX_DRAWINGS) { res.status(400).json({ success: false, errorMessage: `An analysis can hold up to ${MAX_DRAWINGS} drawings` }); return; }
  }

  const data = { ...(req.body as { data: Record<string, unknown> }).data, id: drawingId, analysisId: id };
  const now = Date.now();
  const author = live ? existing!.author_id : user.id;
  const version = (existing?.version ?? 0) + 1;
  db().prepare(
    `INSERT INTO analysis_drawings (id, analysis_id, author_id, data, version, updated_by, updated_at, deleted_at)
     VALUES (@id, @analysisId, @author, @data, @version, @by, @now, NULL)
     ON CONFLICT (analysis_id, id) DO UPDATE SET
       author_id = @author, data = @data, version = @version, updated_by = @by, updated_at = @now, deleted_at = NULL`,
  ).run({ id: drawingId, analysisId: id, author, data: JSON.stringify(data), version, by: user.id, now });

  const row = db().prepare('SELECT * FROM analysis_drawings WHERE analysis_id = ? AND id = ?').get(id, drawingId) as DrawingRow;
  sendToAnalysis(id, 'drawing.upserted', toDrawing(row));
  res.json({ success: true, data: toDrawing(row) });
});

router.delete('/:id/drawings/:drawingId', (req, res) => {
  const user = me(req);
  const m = requireMember(req, res);
  if (!m) return;
  const { id, drawingId } = req.params;
  const existing = db().prepare('SELECT author_id FROM analysis_drawings WHERE analysis_id = ? AND id = ? AND deleted_at IS NULL').get(id, drawingId) as { author_id: number } | undefined;
  if (!existing) { res.json({ success: true }); return; }
  if (!canEditDrawing(m, user.id, existing.author_id)) {
    res.status(403).json({ success: false, errorMessage: m.role === 'viewer' ? 'You can only view this analysis' : 'Only its author can delete this drawing' });
    return;
  }
  const now = Date.now();
  db().prepare('UPDATE analysis_drawings SET deleted_at = ?, updated_by = ?, updated_at = ? WHERE analysis_id = ? AND id = ?').run(now, user.id, now, id, drawingId);
  sendToAnalysis(id, 'drawing.deleted', { analysisId: id, id: drawingId });
  res.json({ success: true });
});

export default router;
