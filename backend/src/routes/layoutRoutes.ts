import { Router, type Request } from 'express';
import crypto from 'crypto';
import { z } from 'zod';
import { validateBody } from '../validate';
import { getIdentityDb } from '../identity/db';
import { requireUser, type AuthedRequest } from '../identity/session';

/**
 * Chart layout templates (one row per template) and their read-only share links.
 * Signed-in accounts only — opening a share link also requires signing in.
 * See docs/shared/layout-templates/README.md.
 */
const router = Router();

interface TemplateRow {
  id: string;
  name: string;
  data: string;
  schema_version: number;
  created_at: number;
  updated_at: number;
  last_used_at: number;
  share_token: string | null;
}

const toTemplate = (r: TemplateRow) => ({
  id: r.id,
  name: r.name,
  snapshot: JSON.parse(r.data),
  schemaVersion: r.schema_version,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
  lastUsedAt: r.last_used_at,
  shareToken: r.share_token,
});

router.use(requireUser);
const userId = (req: Request) => (req as AuthedRequest).user.id;

// GET /layouts/shared/:token — any signed-in user with the link can read the frozen copy
router.get('/shared/:token', (req, res) => {
  const row = getIdentityDb()
    .prepare('SELECT name, data, schema_version FROM shared_layouts WHERE token = ?')
    .get(req.params.token) as { name: string; data: string; schema_version: number } | undefined;
  if (!row) {
    res.status(404).json({ success: false, errorMessage: 'This shared layout no longer exists' });
    return;
  }
  res.json({ success: true, data: { name: row.name, snapshot: JSON.parse(row.data), schemaVersion: row.schema_version } });
});

// GET /layouts — the signed-in user's templates
router.get('/', (req, res) => {
  const rows = getIdentityDb()
    .prepare(
      `SELECT t.*, s.token AS share_token FROM layout_templates t
       LEFT JOIN shared_layouts s ON s.template_id = t.id
       WHERE t.user_id = ? ORDER BY t.created_at`,
    )
    .all(userId(req)) as TemplateRow[];
  res.json({ success: true, data: rows.map(toTemplate) });
});

// PUT /layouts/:id — create or replace one template
const TemplateBodySchema = z.object({
  name: z.string().trim().min(1).max(80),
  snapshot: z.record(z.string(), z.unknown()),
  schemaVersion: z.number().int().min(1),
  createdAt: z.number().optional(),
  updatedAt: z.number().optional(),
  lastUsedAt: z.number().optional(),
});

router.put('/:id', validateBody(TemplateBodySchema), (req, res) => {
  const body = req.body as z.infer<typeof TemplateBodySchema>;
  const now = Date.now();
  const result = getIdentityDb()
    .prepare(
      `INSERT INTO layout_templates (id, user_id, name, data, schema_version, created_at, updated_at, last_used_at)
       VALUES (@id, @userId, @name, @data, @schemaVersion, @createdAt, @updatedAt, @lastUsedAt)
       ON CONFLICT(id) DO UPDATE SET
         name = excluded.name, data = excluded.data, schema_version = excluded.schema_version,
         updated_at = excluded.updated_at, last_used_at = excluded.last_used_at
       WHERE layout_templates.user_id = excluded.user_id`,
    )
    .run({
      id: req.params.id,
      userId: userId(req),
      name: body.name,
      data: JSON.stringify(body.snapshot),
      schemaVersion: body.schemaVersion,
      createdAt: body.createdAt ?? now,
      updatedAt: body.updatedAt ?? now,
      lastUsedAt: body.lastUsedAt ?? now,
    });
  if (result.changes === 0) {
    res.status(403).json({ success: false, errorMessage: 'Not your layout' });
    return;
  }
  res.json({ success: true });
});

// DELETE /layouts/:id — also removes its share link
router.delete('/:id', (req, res) => {
  const db = getIdentityDb();
  db.prepare('DELETE FROM shared_layouts WHERE template_id = ? AND user_id = ?').run(req.params.id, userId(req));
  db.prepare('DELETE FROM layout_templates WHERE id = ? AND user_id = ?').run(req.params.id, userId(req));
  res.json({ success: true });
});

// POST /layouts/:id/share — create the share link, or refresh its frozen copy from the saved template
router.post('/:id/share', (req, res) => {
  const db = getIdentityDb();
  const t = db
    .prepare('SELECT name, data, schema_version FROM layout_templates WHERE id = ? AND user_id = ?')
    .get(req.params.id, userId(req)) as { name: string; data: string; schema_version: number } | undefined;
  if (!t) {
    res.status(404).json({ success: false, errorMessage: 'Save the layout before sharing it' });
    return;
  }
  const now = Date.now();
  const existing = db.prepare('SELECT token FROM shared_layouts WHERE template_id = ?').get(req.params.id) as { token: string } | undefined;
  const token = existing?.token ?? crypto.randomBytes(12).toString('base64url');
  db.prepare(
    `INSERT INTO shared_layouts (token, user_id, template_id, name, data, schema_version, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(token) DO UPDATE SET name = excluded.name, data = excluded.data,
       schema_version = excluded.schema_version, updated_at = excluded.updated_at`,
  ).run(token, userId(req), req.params.id, t.name, t.data, t.schema_version, now, now);
  res.json({ success: true, data: { token } });
});

// DELETE /layouts/:id/share — stop sharing (the link stops working)
router.delete('/:id/share', (req, res) => {
  getIdentityDb().prepare('DELETE FROM shared_layouts WHERE template_id = ? AND user_id = ?').run(req.params.id, userId(req));
  res.json({ success: true });
});

export default router;
