import { useStore } from '../store/useStore';
import type { Drawing } from '../types/drawing';
import { watchlistShareService, type FollowedWatchlist, type WatchlistShare } from '../services/watchlistShareService';
import { showToast, errorMessage } from '../utils/toast';
import { debugLog } from '../utils/debugLog';
import { defaultAnalysisId, drawingsOfAnalysis, followAnalysisId, instrumentKeyOf, type SharedAnalysis } from './analysisScope';

/**
 * Shared watchlists, follow only (docs/shared/analyses/ → B. Watchlist sharing).
 * - Owner: this tab mirrors each shared list (name, symbols) and, when chosen, every symbol's
 *   Default drawings to the server whenever they change.
 * - Follower: followed lists arrive live; their drawings become view-only analyses
 *   (`followOf`) that charts can show like any other analysis.
 * Events arrive on the analyses stream (sharedSync.ts forwards them here).
 */

const PUBLISH_DELAY_MS = 600;

/** Owner: what each shared list last sent (stable strings), so only changes go out. */
const sentList = new Map<string, string>();
const sentDrawings = new Map<string, Map<string, string>>();
let publishTimer: ReturnType<typeof setTimeout> | null = null;
let publishing = false;
let unsubscribe: (() => void) | null = null;

function stable(v: unknown): string {
  if (v === null || typeof v !== 'object') return JSON.stringify(v);
  if (Array.isArray(v)) return `[${v.map(stable).join(',')}]`;
  return `{${Object.keys(v as object).sort().filter((k) => (v as Record<string, unknown>)[k] !== undefined)
    .map((k) => `${JSON.stringify(k)}:${stable((v as Record<string, unknown>)[k])}`).join(',')}}`;
}

// ---------------------------------------------------------------------------
// Owner: publish my shared lists
// ---------------------------------------------------------------------------

/** Default drawings per instrument key of a list (keys without drawings included, as empty). */
function listDrawings(symbols: { id: string | number }[]): Map<string, Drawing[]> {
  const drawings = useStore.getState().drawings;
  const out = new Map<string, Drawing[]>();
  for (const c of symbols) {
    const key = instrumentKeyOf(String(c.id));
    if (!out.has(key)) out.set(key, drawingsOfAnalysis(drawings, defaultAnalysisId(key)));
  }
  return out;
}

async function publish(): Promise<void> {
  if (publishing) { schedulePublish(); return; }
  publishing = true;
  try {
    const st = useStore.getState();
    for (const share of st.watchlistShares) {
      const list = st.watchlists.find((w) => w.id === share.id);
      if (!list) {
        // The list was deleted: stop sharing it
        await watchlistShareService.stop(share.id).catch(() => {});
        useStore.getState().dropWatchlistShare(share.id);
        sentList.delete(share.id);
        sentDrawings.delete(share.id);
        continue;
      }
      const meta = stable({ name: list.name, symbols: list.symbols });
      if (sentList.get(share.id) !== meta) {
        await watchlistShareService.update(share.id, { name: list.name, symbols: list.symbols });
        sentList.set(share.id, meta);
      }
      if (!share.includeDrawings) continue;
      const sent = sentDrawings.get(share.id) ?? new Map<string, string>();
      const now = listDrawings(list.symbols);
      const byKey: Record<string, Drawing[]> = {};
      for (const [key, ds] of now) {
        const s = stable(ds);
        if (sent.get(key) !== s && !(ds.length === 0 && !sent.has(key))) byKey[key] = ds;
      }
      // Symbols taken off the list: clear what was sent for them
      for (const key of sent.keys()) if (!now.has(key)) byKey[key] = [];
      if (Object.keys(byKey).length > 0) {
        await watchlistShareService.putDrawings(share.id, byKey);
        for (const [key, ds] of Object.entries(byKey)) {
          if (ds.length === 0) sent.delete(key);
          else sent.set(key, stable(ds));
        }
        sentDrawings.set(share.id, sent);
      }
    }
  } catch (err) {
    debugLog.log('watchlists.publish.failed', errorMessage(err));
  } finally {
    publishing = false;
  }
}

function schedulePublish(): void {
  if (publishTimer) clearTimeout(publishTimer);
  publishTimer = setTimeout(() => { publishTimer = null; void publish(); }, PUBLISH_DELAY_MS);
}

/** Forget what was sent for a list so everything goes out again. */
function resend(id: string): void {
  sentList.delete(id);
  sentDrawings.delete(id);
  schedulePublish();
}

// ---------------------------------------------------------------------------
// Follower: followed lists' drawings as view-only analyses
// ---------------------------------------------------------------------------

function followAnalysis(list: FollowedWatchlist, key: string): SharedAnalysis | null {
  const contract = list.symbols.find((c) => instrumentKeyOf(String(c.id)) === key);
  if (!contract) return null;
  return {
    id: followAnalysisId(list.id, key),
    instrumentKey: key,
    name: list.name,
    createdAt: list.updatedAt,
    contract,
    ownerId: list.ownerId,
    editMode: 'all',
    myRole: 'viewer',
    members: [{ userId: list.ownerId, email: list.ownerEmail, role: 'owner', addedAt: 0 }],
    invites: [],
    updatedAt: list.updatedAt,
    followOf: list.id,
  };
}

function clearFollowDrawings(listId: string): void {
  const st = useStore.getState();
  for (const a of st.sharedAnalyses) if (a.followOf === listId) st.dropSharedAnalysis(a.id);
}

/** Applies a followed list's drawings. `all`: byKey is the complete set (others are removed). */
function applyFollowDrawings(list: FollowedWatchlist, byKey: Record<string, Drawing[]>, all: boolean): void {
  const st = useStore.getState();
  if (!list.includeDrawings) { clearFollowDrawings(list.id); return; }
  const keys = new Set(Object.keys(byKey));
  if (all) for (const a of st.sharedAnalyses) if (a.followOf === list.id) keys.add(a.instrumentKey);
  for (const key of keys) {
    const id = followAnalysisId(list.id, key);
    const ds = byKey[key] ?? [];
    const meta = ds.length > 0 ? followAnalysis(list, key) : null;
    if (!meta) {
      if (st.sharedAnalyses.some((a) => a.id === id)) useStore.getState().dropSharedAnalysis(id);
      continue;
    }
    useStore.getState().upsertSharedAnalysis(meta);
    useStore.getState().replaceAnalysisDrawings(id, ds.map((d) => ({ ...d, id: `${id}:${d.id}`, analysisId: id, authorId: list.ownerId }) as Drawing));
  }
}

async function loadFollowDrawings(list: FollowedWatchlist): Promise<void> {
  if (!list.includeDrawings) { clearFollowDrawings(list.id); return; }
  applyFollowDrawings(list, await watchlistShareService.drawings(list.id), true);
}

// ---------------------------------------------------------------------------
// Loading and live events
// ---------------------------------------------------------------------------

export async function reloadWatchlistShares(): Promise<void> {
  const { owned, following } = await watchlistShareService.list();
  const st = useStore.getState();
  st.setWatchlistShares(owned);
  for (const w of st.followedWatchlists) if (!following.some((f) => f.id === w.id)) clearFollowDrawings(w.id);
  st.setFollowedWatchlists(following);
  // Owner: the server may be behind (edits made while away) — send everything once
  sentList.clear();
  sentDrawings.clear();
  schedulePublish();
  await Promise.all(following.map((l) => loadFollowDrawings(l).catch(() => {})));
}

export const WATCHLIST_EVENTS = ['watchlist.added', 'watchlist.updated', 'watchlist.drawings', 'watchlist.removed', 'watchlist.owner'];

export function handleWatchlistEvent(type: string, data: unknown): void {
  const st = useStore.getState();
  switch (type) {
    case 'watchlist.added': {
      const { list, from } = data as { list: FollowedWatchlist; from: string };
      st.upsertFollowedWatchlist(list);
      void loadFollowDrawings(list).catch(() => {});
      showToast('info', `${from} shared the watchlist "${list.name}" with you`, 'Find it in the Watchlist menu under Shared with me.');
      return;
    }
    case 'watchlist.updated': {
      const list = data as FollowedWatchlist;
      st.upsertFollowedWatchlist(list);
      void loadFollowDrawings(list).catch(() => {});
      return;
    }
    case 'watchlist.drawings': {
      const { id, byKey } = data as { id: string; byKey: Record<string, Drawing[]> };
      const list = st.followedWatchlists.find((w) => w.id === id);
      if (list) applyFollowDrawings(list, byKey, false);
      return;
    }
    case 'watchlist.removed': {
      const { id, name, reason } = data as { id: string; name: string; reason: string };
      if (!st.followedWatchlists.some((w) => w.id === id)) return;
      clearFollowDrawings(id);
      st.dropFollowedWatchlist(id);
      showToast('info', reason === 'stopped' ? `"${name}" is no longer shared` : `You no longer have "${name}"`);
      return;
    }
    case 'watchlist.owner':
      st.upsertWatchlistShare(data as WatchlistShare);
      return;
  }
}

export function startWatchlistShareSync(): void {
  stopWatchlistShareSync();
  unsubscribe = useStore.subscribe((s, prev) => {
    if (s.watchlistShares.length === 0) return;
    if (s.watchlists !== prev.watchlists || s.drawings !== prev.drawings || s.watchlistShares !== prev.watchlistShares) schedulePublish();
  });
}

export function stopWatchlistShareSync(): void {
  unsubscribe?.();
  unsubscribe = null;
  if (publishTimer) clearTimeout(publishTimer);
  publishTimer = null;
  sentList.clear();
  sentDrawings.clear();
}

// ---------------------------------------------------------------------------
// Actions
// ---------------------------------------------------------------------------

/** Starts sharing one of my lists (or returns it if already shared). */
export async function shareWatchlist(id: string, includeDrawings: boolean): Promise<WatchlistShare> {
  const list = useStore.getState().watchlists.find((w) => w.id === id);
  if (!list) throw new Error('List not found');
  const share = await watchlistShareService.share(id, list.name, list.symbols, includeDrawings);
  useStore.getState().upsertWatchlistShare(share);
  resend(id);
  return share;
}

export async function setWatchlistIncludeDrawings(id: string, on: boolean): Promise<void> {
  const share = await watchlistShareService.update(id, { includeDrawings: on });
  useStore.getState().upsertWatchlistShare(share);
  resend(id);
}

export async function stopSharingWatchlist(id: string): Promise<void> {
  await watchlistShareService.stop(id);
  useStore.getState().dropWatchlistShare(id);
  sentList.delete(id);
  sentDrawings.delete(id);
}

export async function unfollowWatchlist(id: string): Promise<void> {
  await watchlistShareService.unfollow(id);
  clearFollowDrawings(id);
  useStore.getState().dropFollowedWatchlist(id);
}

/** Opens a share link: follows the list and shows it. */
export async function followFromLink(token: string): Promise<void> {
  try {
    const { list, ownListId } = await watchlistShareService.follow(token);
    const st = useStore.getState();
    st.setWatchlistOpen(true);
    if (ownListId) { st.setActiveWatchlist(ownListId); showToast('info', `"${list.name}" is your own list`); return; }
    st.upsertFollowedWatchlist(list);
    st.viewFollowedWatchlist(list.id);
    await loadFollowDrawings(list).catch(() => {});
    showToast('info', `You're following "${list.name}"`, `Shared by ${list.ownerEmail}. It stays in sync with theirs.`);
  } catch (err) {
    showToast('error', "Couldn't open the shared watchlist", errorMessage(err));
  }
}

/** Copies a followed list (and, if it carries drawings, a copy of them) into my own lists. */
export function copyFollowedWatchlist(id: string, name: string): void {
  const st = useStore.getState();
  const list = st.followedWatchlists.find((w) => w.id === id);
  if (!list) return;
  st.copyWatchlist(id, name);
  if (!list.includeDrawings) return;
  for (const a of useStore.getState().sharedAnalyses) {
    if (a.followOf === id) useStore.getState().duplicateAnalysis(a.id, a.contract, name);
  }
}
