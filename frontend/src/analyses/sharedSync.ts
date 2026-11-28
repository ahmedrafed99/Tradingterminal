import { useStore } from '../store/useStore';
import type { Drawing } from '../types/drawing';
import { analysisService, fromRemote, type RemoteDrawing } from '../services/analysisService';
import { showToast, errorMessage } from '../utils/toast';
import { debugLog } from '../utils/debugLog';
import { drawingAnalysisId, findShared, type AnalysisRole, type SharedAnalysis, type SharedFolder } from './analysisScope';
import { handleWatchlistEvent, reloadWatchlistShares, startWatchlistShareSync, stopWatchlistShareSync, WATCHLIST_EVENTS } from './watchlistShareSync';

/**
 * Live sync of shared analyses (docs/shared/analyses/ → Phase 2).
 * Chart code edits `drawings` as usual; this module diffs the shared analyses' drawings against
 * what the server has, sends the changes, and applies changes made by others.
 * The server has the final say: a refused change reloads that analysis (the drawing snaps back).
 */

const SEND_DELAY_MS = 120;

/** Server copy of each shared drawing, as a stable string (what we last sent or received). */
const synced = new Map<string, string>();
const timers = new Map<string, ReturnType<typeof setTimeout>>();
const inFlight = new Set<string>();
const dirty = new Set<string>();
let applying = false;
let unsubscribe: (() => void) | null = null;
let source: EventSource | null = null;

function stable(v: unknown): string {
  if (v === null || typeof v !== 'object') return JSON.stringify(v);
  if (Array.isArray(v)) return `[${v.map(stable).join(',')}]`;
  return `{${Object.keys(v as object).sort().filter((k) => (v as Record<string, unknown>)[k] !== undefined)
    .map((k) => `${JSON.stringify(k)}:${stable((v as Record<string, unknown>)[k])}`).join(',')}}`;
}

/** Applies server state to the store without it being sent back. */
function apply(fn: () => void): void {
  applying = true;
  try { fn(); } finally { applying = false; }
}

const myId = () => useStore.getState().user?.id ?? null;
/** Server analyses I'm in (a followed list's view-only drawings aren't synced). */
const sharedIds = () => new Set(useStore.getState().sharedAnalyses.filter((a) => !a.followOf).map((a) => a.id));

/** Shared drawings currently in the store, by id. */
function sharedDrawingsNow(): Map<string, Drawing> {
  const ids = sharedIds();
  const out = new Map<string, Drawing>();
  for (const d of useStore.getState().drawings) if (ids.has(drawingAnalysisId(d))) out.set(d.id, d);
  return out;
}

/** Replaces one drawing in the store with the server's copy (or removes it). */
function applyRemoteDrawing(d: Drawing | null, id: string): void {
  apply(() => useStore.setState((s) => {
    const exists = s.drawings.some((x) => x.id === id);
    if (!d) return exists ? { drawings: s.drawings.filter((x) => x.id !== id), selectedDrawingIds: s.selectedDrawingIds.filter((x) => x !== id) } : {};
    return { drawings: exists ? s.drawings.map((x) => (x.id === id ? d : x)) : [...s.drawings, d] };
  }));
}

/** Loads one shared analysis' drawings from the server and makes them the local copy. */
export async function reloadAnalysisDrawings(analysisId: string): Promise<void> {
  const remote = await analysisService.drawings(analysisId);
  const list = remote.map(fromRemote);
  for (const [id] of synced) if (!list.some((d) => d.id === id) && useStore.getState().drawings.find((d) => d.id === id && drawingAnalysisId(d) === analysisId)) synced.delete(id);
  for (const d of list) synced.set(d.id, stable(d));
  apply(() => useStore.getState().replaceAnalysisDrawings(analysisId, list));
}

/** Loads every shared analysis and its drawings. */
export async function reloadAll(): Promise<void> {
  const [list, folders] = await Promise.all([analysisService.list(), analysisService.folders()]);
  const before = sharedIds();
  apply(() => useStore.getState().setSharedAnalyses(list));
  useStore.getState().setSharedFolders(folders);
  // Analyses we lost while offline: drop them locally
  for (const id of before) if (!list.some((a) => a.id === id)) apply(() => useStore.getState().dropSharedAnalysis(id));
  await Promise.all(list.map((a) => reloadAnalysisDrawings(a.id)));
}

/** A change the server refused: tell why and snap back to the server's copy. */
async function refused(analysisId: string, err: unknown): Promise<void> {
  showToast('warning', "Your change wasn't saved", errorMessage(err));
  try {
    await reloadAll();
  } catch {
    if (!findShared(analysisId, useStore.getState())) return;
    await reloadAnalysisDrawings(analysisId).catch(() => {});
  }
}

async function send(id: string): Promise<void> {
  const d = sharedDrawingsNow().get(id);
  const analysisId = d ? drawingAnalysisId(d) : null;
  inFlight.add(id);
  try {
    if (d && analysisId) {
      const saved = await analysisService.putDrawing(analysisId, d);
      const fresh = fromRemote(saved);
      synced.set(id, stable(fresh));
      // Pick up what the server added (author) unless the drawing changed again meanwhile
      if (!dirty.has(id) && !timers.has(id) && fresh.authorId !== d.authorId) applyRemoteDrawing({ ...d, authorId: fresh.authorId }, id);
    } else {
      const known = synced.get(id);
      synced.delete(id);
      if (known) {
        const prev = JSON.parse(known) as Drawing;
        await analysisService.deleteDrawing(drawingAnalysisId(prev), id);
      }
    }
  } catch (err) {
    debugLog.log('analyses.sync.refused', { id, err: errorMessage(err) });
    const fallback = analysisId ?? (synced.get(id) ? drawingAnalysisId(JSON.parse(synced.get(id)!) as Drawing) : null);
    if (fallback) await refused(fallback, err);
  } finally {
    inFlight.delete(id);
    if (dirty.delete(id)) schedule(id);
  }
}

function schedule(id: string): void {
  const t = timers.get(id);
  if (t) clearTimeout(t);
  timers.set(id, setTimeout(() => {
    timers.delete(id);
    if (inFlight.has(id)) { dirty.add(id); return; }
    void send(id);
  }, SEND_DELAY_MS));
}

/** Store watcher: anything that differs from the server copy gets sent. */
function onStoreChange(): void {
  if (applying) return;
  const now = sharedDrawingsNow();
  for (const [id, d] of now) if (synced.get(id) !== stable(d)) schedule(id);
  for (const [id, known] of synced) {
    if (now.has(id)) continue;
    // Gone locally. Only a delete if its analysis is still shared (not when access was dropped).
    if (sharedIds().has(drawingAnalysisId(JSON.parse(known) as Drawing))) schedule(id);
  }
}

// ---------------------------------------------------------------------------
// Live events from others
// ---------------------------------------------------------------------------

function onEvent(type: string, raw: string): void {
  let data: unknown;
  try { data = JSON.parse(raw); } catch { return; }
  const st = useStore.getState();
  switch (type) {
    case 'ready':
      void reloadAll().catch((err) => debugLog.log('analyses.sync.reload', errorMessage(err)));
      void reloadWatchlistShares().catch((err) => debugLog.log('watchlists.sync.reload', errorMessage(err)));
      return;
    case 'drawing.upserted': {
      const r = data as RemoteDrawing;
      if (r.updatedBy === myId() || !findShared(r.analysisId, st)) return; // our own echo
      const d = fromRemote(r);
      synced.set(d.id, stable(d));
      applyRemoteDrawing(d, d.id);
      return;
    }
    case 'drawing.deleted': {
      const { id } = data as { id: string };
      synced.delete(id);
      applyRemoteDrawing(null, id);
      return;
    }
    case 'analysis.updated':
    case 'members.changed':
      if ((data as SharedAnalysis | null)?.id) apply(() => st.upsertSharedAnalysis(data as SharedAnalysis));
      return;
    case 'invited': {
      const a = data as SharedAnalysis;
      apply(() => st.upsertSharedAnalysis(a));
      void reloadAnalysisDrawings(a.id).catch(() => {});
      const owner = a.members.find((m) => m.role === 'owner')?.email ?? 'Someone';
      showToast('info', `${owner} shared "${a.name}" with you`, 'Find it in Analyses → Shared with me.');
      return;
    }
    case 'invited.batch': {
      // Several analyses at once: one notice for all of them
      const { from, analyses, folder } = data as { from: string; analyses: SharedAnalysis[]; folder?: string };
      for (const a of analyses) {
        apply(() => useStore.getState().upsertSharedAnalysis(a));
        void reloadAnalysisDrawings(a.id).catch(() => {});
      }
      const names = analyses.map((a) => a.name);
      const detail = names.length <= 3 ? names.join(', ') : `${names.slice(0, 3).join(', ')} +${names.length - 3} more`;
      if (folder) {
        showToast('info', `${from} shared the folder "${folder}" with you`, `${names.length ? `${detail}. ` : ''}New analyses they add to it will show up in Analyses → Shared with me.`);
        return;
      }
      showToast('info', `${from} shared ${analyses.length === 1 ? `"${names[0]}"` : `${analyses.length} analyses`} with you`, `${detail}. Find them in Analyses → Shared with me.`);
      return;
    }
    case 'access.removed': {
      const { analysisId, reason } = data as { analysisId: string; reason: string };
      const a = findShared(analysisId, st);
      for (const [id, known] of synced) if (drawingAnalysisId(JSON.parse(known) as Drawing) === analysisId) synced.delete(id);
      apply(() => st.dropSharedAnalysis(analysisId));
      if (a && reason === 'removed') showToast('warning', `You no longer have access to "${a.name}"`);
      if (a && reason === 'deleted' && a.myRole !== 'owner') showToast('info', `"${a.name}" was deleted by its owner`);
      return;
    }
    default:
      if (WATCHLIST_EVENTS.includes(type)) handleWatchlistEvent(type, data);
  }
}

const EVENTS = ['ready', 'drawing.upserted', 'drawing.deleted', 'analysis.updated', 'members.changed', 'invited', 'invited.batch', 'access.removed', ...WATCHLIST_EVENTS];

/** Starts syncing for the signed-in user (shared analyses, folders and watchlists). Returns a stop function. */
export function startSharedSync(): () => void {
  stopSharedSync();
  unsubscribe = useStore.subscribe((s, prev) => {
    if (s.drawings !== prev.drawings) onStoreChange();
  });
  startWatchlistShareSync();
  source = analysisService.connect();
  for (const type of EVENTS) source.addEventListener(type, (e) => onEvent(type, (e as MessageEvent).data));
  return stopSharedSync;
}

export function stopSharedSync(): void {
  stopWatchlistShareSync();
  unsubscribe?.();
  unsubscribe = null;
  source?.close();
  source = null;
  for (const t of timers.values()) clearTimeout(t);
  timers.clear();
  synced.clear();
  dirty.clear();
}

/**
 * Shares a private analysis: uploads it and its drawings; the caller becomes owner.
 * Its drawings then live on the server and sync live.
 */
export async function shareAnalysis(id: string): Promise<SharedAnalysis> {
  const st = useStore.getState();
  const a = st.analyses.find((x) => x.id === id);
  if (!a) throw new Error('Analysis not found');
  const drawings = st.drawings.filter((d) => drawingAnalysisId(d) === id);
  // Only folders that exist locally travel along (a stale id would group it wrongly)
  const folderId = a.folderId && st.analysisFolders.some((f) => f.id === a.folderId) ? a.folderId : null;
  const shared = await analysisService.share({ ...a, folderId }, drawings);
  apply(() => useStore.getState().upsertSharedAnalysis(shared));
  await reloadAnalysisDrawings(id);
  return shared;
}

/** Leaves (member) or deletes (owner) a shared analysis. */
export async function leaveOrDelete(a: SharedAnalysis): Promise<void> {
  if (a.myRole === 'owner') await analysisService.remove(a.id);
  else await analysisService.leave(a.id);
  for (const [id, known] of synced) if (drawingAnalysisId(JSON.parse(known) as Drawing) === a.id) synced.delete(id);
  apply(() => useStore.getState().dropSharedAnalysis(a.id));
}

/**
 * Shares several analyses with one person: private ones are shared first, then one invite
 * covers them all. Analyses owned by someone else are skipped. Returns how many were added.
 */
export async function shareManyWith(ids: string[], email: string, role: 'editor' | 'viewer'): Promise<{ added: number; skipped: number; full: number }> {
  const st = useStore.getState();
  const myId = st.user?.id ?? null;
  const own = ids.filter((id) => st.analyses.some((a) => a.id === id) || st.sharedAnalyses.some((a) => a.id === id && a.ownerId === myId));
  for (const id of own) if (st.analyses.some((a) => a.id === id)) await shareAnalysis(id);
  const res = await analysisService.addMemberToMany(own, email, role);
  for (const a of res.analyses) applyAnalysis(a);
  return { added: res.added, skipped: res.skipped, full: res.full };
}

/** Removes one person from every analysis I own. */
export async function removePersonFromAll(userId: number): Promise<number> {
  const list = await analysisService.removeFromAll(userId);
  for (const a of list) applyAnalysis(a);
  return list.length;
}

/** Applies a fresh copy of an analysis returned by a members/settings call. */
export function applyAnalysis(a: SharedAnalysis): void {
  apply(() => useStore.getState().upsertSharedAnalysis(a));
}

// ---------------------------------------------------------------------------
// Folders (docs/shared/analyses/ → C. Shared folders)
// ---------------------------------------------------------------------------

const isSharedFolder = (folderId: string | null | undefined) =>
  !!folderId && useStore.getState().sharedFolders.some((f) => f.id === folderId);

/** Moves one of my analyses to a folder (null: out of folders). In a shared folder, its people get it. */
export async function moveAnalysisToFolder(id: string, folderId: string | null): Promise<void> {
  const st = useStore.getState();
  if (st.analyses.some((a) => a.id === id)) {
    st.setAnalysisFolder(id, folderId);
    if (isSharedFolder(folderId)) await shareAnalysis(id);
    return;
  }
  const shared = findShared(id, st);
  if (shared?.myRole === 'owner') applyAnalysis(await analysisService.update(id, { folderId }));
}

/** Invites someone to a folder: it becomes shared, and so does everything in it. */
export async function shareFolderWith(folderId: string, email: string, role: Exclude<AnalysisRole, 'owner'>): Promise<SharedFolder> {
  const st = useStore.getState();
  const folder = st.analysisFolders.find((f) => f.id === folderId);
  if (!folder) throw new Error('Folder not found');
  if (!isSharedFolder(folderId)) useStore.getState().upsertSharedFolder(await analysisService.shareFolder(folderId, folder.name));
  // Everything in it goes on the server (with the folder) before the invite covers it
  for (const a of useStore.getState().analyses.filter((x) => x.folderId === folderId)) await shareAnalysis(a.id);
  const f = await analysisService.addFolderMember(folderId, email, role);
  useStore.getState().upsertSharedFolder(f);
  return f;
}

/** Applies a folder returned by a members call. */
export function applyFolder(f: SharedFolder): void {
  useStore.getState().upsertSharedFolder(f);
}

export async function renameFolderEverywhere(id: string, name: string): Promise<void> {
  useStore.getState().renameFolder(id, name);
  if (isSharedFolder(id)) applyFolder(await analysisService.renameFolder(id, name));
}

/** Stops sharing a folder: its people lose what they got through it. The analyses stay mine. */
export async function stopSharingFolder(id: string): Promise<void> {
  await analysisService.unshareFolder(id);
  useStore.getState().dropSharedFolder(id);
}

/** Deletes a folder. Its analyses aren't deleted: they move out (and leave the folder's people). */
export async function deleteFolderEverywhere(id: string): Promise<void> {
  if (isSharedFolder(id)) await stopSharingFolder(id);
  const st = useStore.getState();
  const myId = st.user?.id ?? null;
  for (const a of st.sharedAnalyses) {
    if (a.folderId === id && a.ownerId === myId) applyAnalysis(await analysisService.update(a.id, { folderId: null }));
  }
  useStore.getState().deleteFolder(id);
}
