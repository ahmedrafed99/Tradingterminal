import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { validateBody } from '../validate';
import { getIdentityDb } from '../identity/db';
import { requireUser, type AuthedRequest } from '../identity/session';
import { APP_URL, sendShareEmail, wantsInviteEmails } from '../analyses/inviteEmails';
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
  folder_id: string | null;
  created_at: number;
  updated_at: number;
}

interface FolderRow {
  id: string;
  owner_id: number;
  name: string;
  created_at: number;
  updated_at: number;
}

const getFolder = (id: string | null | undefined) =>
  (id ? db().prepare('SELECT * FROM analysis_folders WHERE id = ?').get(id) as FolderRow | undefined : undefined);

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
    folderId: a.folder_id ?? null,
    folderName: getFolder(a.folder_id)?.name ?? null,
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

// ---------------------------------------------------------------------------
// Folders: a shared folder's people get every analysis the owner puts in it
// ---------------------------------------------------------------------------

/** Analyses in a folder (only the folder owner's own). */
function folderAnalysisIds(folderId: string): string[] {
  const f = getFolder(folderId);
  if (!f) return [];
  return (db().prepare('SELECT id FROM analyses WHERE folder_id = ? AND owner_id = ?').all(folderId, f.owner_id) as { id: string }[]).map((r) => r.id);
}

/** Gives an analysis the people of its shared folder. Returns who was newly added. */
function addFolderMembers(analysisId: string, folderId: string): number[] {
  if (!getFolder(folderId)) return [];
  const members = db().prepare('SELECT user_id, role FROM folder_members WHERE folder_id = ?').all(folderId) as { user_id: number; role: AnalysisRole }[];
  const now = Date.now();
  const added: number[] = [];
  for (const m of members) {
    const r = db().prepare('INSERT OR IGNORE INTO analysis_members (analysis_id, user_id, role, added_at, via_folder) VALUES (?, ?, ?, ?, 1)').run(analysisId, m.user_id, m.role, now);
    if (r.changes) added.push(m.user_id);
  }
  return added;
}

/** Takes away the people an analysis got from its folder. Returns who was removed. */
function removeFolderMembers(analysisId: string): number[] {
  const ids = (db().prepare("SELECT user_id FROM analysis_members WHERE analysis_id = ? AND via_folder = 1 AND role != 'owner'").all(analysisId) as { user_id: number }[]).map((r) => r.user_id);
  db().prepare("DELETE FROM analysis_members WHERE analysis_id = ? AND via_folder = 1 AND role != 'owner'").run(analysisId);
  return ids;
}

/** Moves one of my analyses to another folder (or none): folder people follow it. */
function moveToFolder(id: string, folderId: string | null, ownerId: number): void {
  const cur = db().prepare('SELECT folder_id FROM analyses WHERE id = ?').get(id) as { folder_id: string | null } | undefined;
  if (!cur || (cur.folder_id ?? null) === folderId) return;
  const removed = removeFolderMembers(id);
  db().prepare('UPDATE analyses SET folder_id = ?, updated_at = ? WHERE id = ?').run(folderId, Date.now(), id);
  const added = folderId && getFolder(folderId)?.owner_id === ownerId ? addFolderMembers(id, folderId) : [];
  for (const uid of removed) if (!added.includes(uid)) sendToUser(uid, 'access.removed', { analysisId: id, reason: 'removed' });
  for (const uid of added) if (!removed.includes(uid)) sendToUser(uid, 'invited', analysisView(id, uid));
}

/** Folder as its owner sees it. */
function folderView(f: FolderRow) {
  return {
    id: f.id,
    name: f.name,
    members: db()
      .prepare(
        `SELECT m.user_id AS userId, u.email, m.role, m.added_at AS addedAt FROM folder_members m
         JOIN users u ON u.id = m.user_id WHERE m.folder_id = ? ORDER BY m.added_at`,
      )
      .all(f.id),
    invites: db().prepare('SELECT email, role FROM folder_invites WHERE folder_id = ? ORDER BY created_at').all(f.id),
    analysisIds: folderAnalysisIds(f.id),
  };
}

/** Turns invites sent to this person's email into memberships (they may have signed up since). */
function claimInvites(userId: number, email: string): void {
  const folderInvites = db().prepare('SELECT folder_id, role FROM folder_invites WHERE email = ?').all(email.toLowerCase()) as { folder_id: string; role: 'editor' | 'viewer' }[];
  if (folderInvites.length > 0) {
    const now = Date.now();
    db().transaction(() => {
      for (const inv of folderInvites) {
        db().prepare('INSERT OR IGNORE INTO folder_members (folder_id, user_id, role, added_at) VALUES (?, ?, ?, ?)').run(inv.folder_id, userId, inv.role, now);
      }
      db().prepare('DELETE FROM folder_invites WHERE email = ?').run(email.toLowerCase());
    })();
    for (const inv of folderInvites) for (const id of folderAnalysisIds(inv.folder_id)) if (addFolderMembers(id, inv.folder_id).length) broadcastAnalysis(id, 'members.changed');
  }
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

const roleText = (role: AnalysisRole) => (role === 'editor' ? 'an editor' : 'a viewer');

function sendInviteEmail(to: string, inviter: string, analysisName: string, role: AnalysisRole): void {
  sendShareEmail(
    to,
    `${inviter} shared an analysis with you: ${analysisName}`,
    `${inviter} invited you to "${analysisName}" as ${roleText(role)}.\n\nOpen the app and find it under Analyses → Shared with me:\n${APP_URL}\n`,
  );
}

function sendBatchInviteEmail(to: string, inviter: string, names: string[], role: AnalysisRole, folderName?: string): void {
  if (names.length === 1 && !folderName) { sendInviteEmail(to, inviter, names[0], role); return; }
  const list = names.slice(0, 20).map((n) => `  • ${n}`).join('\n') + (names.length > 20 ? `\n  … and ${names.length - 20} more` : '');
  if (folderName) {
    sendShareEmail(
      to,
      `${inviter} shared the folder "${folderName}" with you`,
      `${inviter} invited you to the folder "${folderName}" as ${roleText(role)}. New analyses they add to it are shared with you automatically.${names.length ? `\n\nIn it now:\n${list}` : ''}\n\nOpen the app and find it under Analyses → Shared with me:\n${APP_URL}\n`,
    );
    return;
  }
  sendShareEmail(
    to,
    `${inviter} shared ${names.length} analyses with you`,
    `${inviter} invited you to ${names.length} analyses as ${roleText(role)}:\n\n${list}\n\nOpen the app and find them under Analyses → Shared with me:\n${APP_URL}\n`,
  );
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
  /** Folder it sits in; a shared folder's people get it right away. */
  folderId: z.string().min(1).max(100).nullable().optional(),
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
      `INSERT INTO analyses (id, owner_id, instrument_key, name, contract, edit_mode, folder_id, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 'all', ?, ?, ?)`,
    ).run(req.params.id, user.id, body.instrumentKey, body.name, JSON.stringify(body.contract), body.folderId ?? null, Math.min(body.createdAt ?? now, now), now);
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
  // In a shared folder of mine: its people get it now
  if (body.folderId && getFolder(body.folderId)?.owner_id === user.id) {
    for (const uid of addFolderMembers(req.params.id, body.folderId)) sendToUser(uid, 'invited', analysisView(req.params.id, uid));
  }
  res.json({ success: true, data: analysisView(req.params.id, user.id) });
});

// PATCH /analyses/:id — rename (owner, editors) / editing mode, folder (owner)
const PatchSchema = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  editMode: z.enum(['all', 'own']).optional(),
  folderId: z.string().min(1).max(100).nullable().optional(),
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
  if (body.folderId !== undefined) {
    if (!canManage(m)) { res.status(403).json({ success: false, errorMessage: 'Only the owner can move it' }); return; }
    moveToFolder(req.params.id, body.folderId, me(req).id);
  }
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
    // …and from my shared folders, so new analyses there don't reach them either
    db().prepare('DELETE FROM folder_members WHERE user_id = ? AND folder_id IN (SELECT id FROM analysis_folders WHERE owner_id = ?)').run(target, owner.id);
  })();
  for (const id of ids) {
    sendToUser(target, 'access.removed', { analysisId: id, reason: 'removed' });
    broadcastAnalysis(id, 'members.changed');
  }
  res.json({ success: true, data: ids.map((id) => analysisView(id, owner.id)), removed: ids.length });
});

const RoleSchema = z.object({ role: z.enum(['editor', 'viewer']) });

// ---------------------------------------------------------------------------
// Shared folders (owner only). Folders themselves live in the owner's settings; a folder
// exists here once it's shared, so analyses put in it reach its people.
// ---------------------------------------------------------------------------

/** Loads a folder the caller owns, or answers 404/403. */
function requireFolder(req: Request, res: Response): FolderRow | null {
  const f = getFolder(req.params.fid);
  if (!f) { res.status(404).json({ success: false, errorMessage: 'This folder isn’t shared' }); return null; }
  if (f.owner_id !== me(req).id) { res.status(403).json({ success: false, errorMessage: 'Only the owner can do that' }); return null; }
  return f;
}

// GET /analyses/folders — my shared folders
router.get('/folders', (req, res) => {
  const rows = db().prepare('SELECT * FROM analysis_folders WHERE owner_id = ?').all(me(req).id) as FolderRow[];
  res.json({ success: true, data: rows.map(folderView) });
});

// POST /analyses/folders/:fid/share — make one of my folders shareable (no-op if it already is)
router.post('/folders/:fid/share', validateBody(z.object({ name: z.string().trim().min(1).max(80) })), (req, res) => {
  const existing = getFolder(req.params.fid);
  if (existing) {
    if (existing.owner_id !== me(req).id) { res.status(409).json({ success: false, errorMessage: 'Folder id taken' }); return; }
    res.json({ success: true, data: folderView(existing) });
    return;
  }
  const now = Date.now();
  db().prepare('INSERT INTO analysis_folders (id, owner_id, name, created_at, updated_at) VALUES (?, ?, ?, ?, ?)').run(req.params.fid, me(req).id, (req.body as { name: string }).name, now, now);
  res.json({ success: true, data: folderView(getFolder(req.params.fid)!) });
});

// PATCH /analyses/folders/:fid — rename
router.patch('/folders/:fid', validateBody(z.object({ name: z.string().trim().min(1).max(80) })), (req, res) => {
  const f = requireFolder(req, res);
  if (!f) return;
  db().prepare('UPDATE analysis_folders SET name = ?, updated_at = ? WHERE id = ?').run((req.body as { name: string }).name, Date.now(), f.id);
  for (const id of folderAnalysisIds(f.id)) broadcastAnalysis(id);
  res.json({ success: true, data: folderView(getFolder(f.id)!) });
});

// DELETE /analyses/folders/:fid — stop sharing the folder (its analyses stay, without the folder's people)
router.delete('/folders/:fid', (req, res) => {
  const f = requireFolder(req, res);
  if (!f) return;
  const ids = folderAnalysisIds(f.id);
  for (const id of ids) {
    for (const uid of removeFolderMembers(id)) sendToUser(uid, 'access.removed', { analysisId: id, reason: 'removed' });
  }
  db().prepare('DELETE FROM analysis_folders WHERE id = ?').run(f.id);
  for (const id of ids) broadcastAnalysis(id, 'members.changed');
  res.json({ success: true });
});

// POST /analyses/folders/:fid/members — invite someone to the folder: every analysis in it, now and later
router.post('/folders/:fid/members', validateBody(MemberSchema), (req, res) => {
  const f = requireFolder(req, res);
  if (!f) return;
  const { email, role } = req.body as z.infer<typeof MemberSchema>;
  const count = (db().prepare('SELECT COUNT(*) AS n FROM folder_members WHERE folder_id = ?').get(f.id) as { n: number }).n
    + (db().prepare('SELECT COUNT(*) AS n FROM folder_invites WHERE folder_id = ?').get(f.id) as { n: number }).n;
  if (count >= MAX_MEMBERS) { res.status(400).json({ success: false, errorMessage: `A folder can have up to ${MAX_MEMBERS} people` }); return; }
  const user = db().prepare('SELECT id FROM users WHERE email = ?').get(email) as { id: number } | undefined;
  if (user?.id === f.owner_id) { res.status(400).json({ success: false, errorMessage: 'That’s you' }); return; }
  const ids = folderAnalysisIds(f.id);
  const names = ids.map((id) => (db().prepare('SELECT name FROM analyses WHERE id = ?').get(id) as { name: string }).name);
  const now = Date.now();
  if (user) {
    if (db().prepare('SELECT 1 FROM folder_members WHERE folder_id = ? AND user_id = ?').get(f.id, user.id)) {
      res.status(400).json({ success: false, errorMessage: 'That person already has access' });
      return;
    }
    db().prepare('INSERT INTO folder_members (folder_id, user_id, role, added_at) VALUES (?, ?, ?, ?)').run(f.id, user.id, role, now);
    const added = ids.filter((id) => addFolderMembers(id, f.id).includes(user.id));
    sendToUser(user.id, 'invited.batch', { from: me(req).email, folder: f.name, analyses: added.map((id) => analysisView(id, user.id)) });
    if (wantsInviteEmails(user.id)) sendBatchInviteEmail(email, me(req).email, names, role, f.name);
    for (const id of added) broadcastAnalysis(id, 'members.changed');
  } else {
    db().prepare('INSERT OR REPLACE INTO folder_invites (folder_id, email, role, created_at) VALUES (?, ?, ?, ?)').run(f.id, email, role, now);
    sendBatchInviteEmail(email, me(req).email, names, role, f.name);
  }
  res.json({ success: true, data: folderView(f) });
});

router.patch('/folders/:fid/members/:userId', validateBody(RoleSchema), (req, res) => {
  const f = requireFolder(req, res);
  if (!f) return;
  const target = Number(req.params.userId);
  const { role } = req.body as { role: string };
  db().prepare('UPDATE folder_members SET role = ? WHERE folder_id = ? AND user_id = ?').run(role, f.id, target);
  for (const id of folderAnalysisIds(f.id)) {
    db().prepare("UPDATE analysis_members SET role = ? WHERE analysis_id = ? AND user_id = ? AND via_folder = 1 AND role != 'owner'").run(role, id, target);
    broadcastAnalysis(id, 'members.changed');
  }
  res.json({ success: true, data: folderView(f) });
});

router.delete('/folders/:fid/members/:userId', (req, res) => {
  const f = requireFolder(req, res);
  if (!f) return;
  const target = Number(req.params.userId);
  db().prepare('DELETE FROM folder_members WHERE folder_id = ? AND user_id = ?').run(f.id, target);
  for (const id of folderAnalysisIds(f.id)) {
    const r = db().prepare("DELETE FROM analysis_members WHERE analysis_id = ? AND user_id = ? AND via_folder = 1 AND role != 'owner'").run(id, target);
    if (r.changes) {
      sendToUser(target, 'access.removed', { analysisId: id, reason: 'removed' });
      broadcastAnalysis(id, 'members.changed');
    }
  }
  res.json({ success: true, data: folderView(f) });
});

router.delete('/folders/:fid/invites/:email', (req, res) => {
  const f = requireFolder(req, res);
  if (!f) return;
  db().prepare('DELETE FROM folder_invites WHERE folder_id = ? AND email = ?').run(f.id, req.params.email.toLowerCase());
  res.json({ success: true, data: folderView(f) });
});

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
