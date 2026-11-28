import { getIdentityDb } from '../identity/db';

/**
 * Who may do what on a shared analysis (docs/shared/analyses/ → Rules). Every route and the
 * live stream go through these, so the rules live in one place.
 */
export type AnalysisRole = 'owner' | 'editor' | 'viewer';
export type EditMode = 'all' | 'own';

export interface Membership {
  role: AnalysisRole;
  editMode: EditMode;
  ownerId: number;
}

export function getMembership(analysisId: string, userId: number): Membership | null {
  const row = getIdentityDb()
    .prepare(
      `SELECT m.role, a.edit_mode, a.owner_id FROM analysis_members m
       JOIN analyses a ON a.id = m.analysis_id
       WHERE m.analysis_id = ? AND m.user_id = ?`,
    )
    .get(analysisId, userId) as { role: AnalysisRole; edit_mode: EditMode; owner_id: number } | undefined;
  return row ? { role: row.role, editMode: row.edit_mode, ownerId: row.owner_id } : null;
}

/** Owner: invite, change roles, remove people, editing mode, delete. */
export const canManage = (m: Membership | null): boolean => m?.role === 'owner';

/** Owner and editors can rename. */
export const canRename = (m: Membership | null): boolean => m?.role === 'owner' || m?.role === 'editor';

/** Add a new drawing. */
export const canAddDrawing = (m: Membership | null): boolean => m?.role === 'owner' || m?.role === 'editor';

/**
 * Change or delete an existing drawing. In "own" mode each person's drawings are locked to
 * everyone else — the owner included.
 */
export function canEditDrawing(m: Membership | null, userId: number, authorId: number): boolean {
  if (!canAddDrawing(m)) return false;
  return m!.editMode === 'all' || authorId === userId;
}

/** User ids of everyone in an analysis (for live events). */
export function memberIds(analysisId: string): number[] {
  return (getIdentityDb()
    .prepare('SELECT user_id FROM analysis_members WHERE analysis_id = ?')
    .all(analysisId) as { user_id: number }[]).map((r) => r.user_id);
}
