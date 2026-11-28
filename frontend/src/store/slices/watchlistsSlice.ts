import type { Contract } from '../../services/marketDataService';
import type { FollowedWatchlist, WatchlistShare } from '../../services/watchlistShareService';

/** A named list of view-only instruments (full contracts, so no lookup is needed to show or open them). */
export interface Watchlist {
  id: string;
  name: string;
  symbols: Contract[];
}

export const DEFAULT_WATCHLIST_NAME = 'Watchlist';

function newList(name: string, symbols: Contract[] = []): Watchlist {
  return { id: crypto.randomUUID(), name, symbols: uniqueById(symbols) };
}

function uniqueById(contracts: Contract[]): Contract[] {
  const seen = new Set<string>();
  return contracts.filter((c) => !seen.has(c.id) && !!seen.add(c.id));
}

const DEFAULT_LISTS: Watchlist[] = [{ id: 'default', name: DEFAULT_WATCHLIST_NAME, symbols: [] }];

export interface WatchlistsSlice {
  /** All lists; never empty. Saved per account. */
  watchlists: Watchlist[];
  /** List shown in the panel and edited by stars / the + search. */
  activeWatchlistId: string;
  /** List ids, most recently opened first (for the quick-switch section of the list menu). */
  recentWatchlistIds: string[];
  setActiveWatchlist: (id: string) => void;
  /** Star / unstar on the active list. */
  toggleWatchlist: (contract: Contract) => void;
  /** Creates a list, makes it active and returns its id. */
  createWatchlist: (name: string, symbols?: Contract[]) => string;
  copyWatchlist: (id: string, name: string) => void;
  renameWatchlist: (id: string, name: string) => void;
  clearWatchlist: (id: string) => void;
  /** No-op on the last remaining list. */
  deleteWatchlist: (id: string) => void;

  // --- Sharing (docs/shared/analyses/ → B. Watchlist sharing). Loaded from the server, not saved in settings. ---
  /** Lists others share with me (follow only). */
  followedWatchlists: FollowedWatchlist[];
  /** My lists that are shared: followers, invites, link. */
  watchlistShares: WatchlistShare[];
  /** Followed list shown in the panel instead of my active list (null = my active list). Saved. */
  viewedFollowedId: string | null;
  setFollowedWatchlists: (lists: FollowedWatchlist[]) => void;
  upsertFollowedWatchlist: (list: FollowedWatchlist) => void;
  dropFollowedWatchlist: (id: string) => void;
  setWatchlistShares: (shares: WatchlistShare[]) => void;
  upsertWatchlistShare: (share: WatchlistShare) => void;
  dropWatchlistShare: (id: string) => void;
  /** Shows a followed list in the panel (null: back to my active list). */
  viewFollowedWatchlist: (id: string | null) => void;
}

type Set = {
  (partial: Partial<WatchlistsSlice>): void;
  (fn: (s: WatchlistsSlice) => Partial<WatchlistsSlice>): void;
};

function updateList(s: WatchlistsSlice, id: string, patch: (w: Watchlist) => Partial<Watchlist>): Partial<WatchlistsSlice> {
  return { watchlists: s.watchlists.map((w) => (w.id === id ? { ...w, ...patch(w) } : w)) };
}

/** Upper bound on remembered history; the menu shows fewer. */
const MAX_RECENT = 20;

/** Make `id` the active list and move it to the front of the recent history. */
function activate(s: WatchlistsSlice, id: string): Pick<WatchlistsSlice, 'activeWatchlistId' | 'recentWatchlistIds'> {
  return {
    activeWatchlistId: id,
    recentWatchlistIds: [id, ...s.recentWatchlistIds.filter((r) => r !== id)].slice(0, MAX_RECENT),
  };
}

export const createWatchlistsSlice = (set: Set): WatchlistsSlice => ({
  watchlists: DEFAULT_LISTS,
  activeWatchlistId: DEFAULT_LISTS[0].id,
  recentWatchlistIds: [],
  setActiveWatchlist: (id) => set((s) => (s.watchlists.some((w) => w.id === id) ? { ...activate(s, id), viewedFollowedId: null } : {})),
  toggleWatchlist: (contract) =>
    set((s) => updateList(s, selectActiveWatchlist(s).id, (w) => ({
      symbols: w.symbols.some((c) => c.id === contract.id)
        ? w.symbols.filter((c) => c.id !== contract.id)
        : [...w.symbols, contract],
    }))),
  createWatchlist: (name, symbols = []) => {
    const list = newList(name, symbols);
    set((s) => ({ watchlists: [...s.watchlists, list], ...activate(s, list.id), viewedFollowedId: null }));
    return list.id;
  },
  copyWatchlist: (id, name) =>
    set((s) => {
      const source = s.watchlists.find((w) => w.id === id) ?? s.followedWatchlists.find((w) => w.id === id);
      if (!source) return {};
      const list = newList(name, source.symbols);
      return { watchlists: [...s.watchlists, list], ...activate(s, list.id), viewedFollowedId: null };
    }),
  renameWatchlist: (id, name) => set((s) => updateList(s, id, () => ({ name }))),
  clearWatchlist: (id) => set((s) => updateList(s, id, () => ({ symbols: [] }))),
  deleteWatchlist: (id) =>
    set((s) => {
      if (s.watchlists.length <= 1) return {};
      const watchlists = s.watchlists.filter((w) => w.id !== id);
      const recentWatchlistIds = s.recentWatchlistIds.filter((r) => r !== id);
      if (s.activeWatchlistId !== id) return { watchlists, recentWatchlistIds };
      // Fall back to the most recently used remaining list.
      const next = recentWatchlistIds.find((r) => watchlists.some((w) => w.id === r)) ?? watchlists[0].id;
      return { watchlists, ...activate({ ...s, recentWatchlistIds }, next) };
    }),

  followedWatchlists: [],
  watchlistShares: [],
  viewedFollowedId: null,
  setFollowedWatchlists: (followedWatchlists) => set({ followedWatchlists }),
  upsertFollowedWatchlist: (list) =>
    set((s) => ({
      followedWatchlists: s.followedWatchlists.some((w) => w.id === list.id)
        ? s.followedWatchlists.map((w) => (w.id === list.id ? list : w))
        : [...s.followedWatchlists, list],
    })),
  dropFollowedWatchlist: (id) =>
    set((s) => ({
      followedWatchlists: s.followedWatchlists.filter((w) => w.id !== id),
      viewedFollowedId: s.viewedFollowedId === id ? null : s.viewedFollowedId,
    })),
  setWatchlistShares: (watchlistShares) => set({ watchlistShares }),
  upsertWatchlistShare: (share) =>
    set((s) => ({
      watchlistShares: s.watchlistShares.some((w) => w.id === share.id)
        ? s.watchlistShares.map((w) => (w.id === share.id ? share : w))
        : [...s.watchlistShares, share],
    })),
  dropWatchlistShare: (id) => set((s) => ({ watchlistShares: s.watchlistShares.filter((w) => w.id !== id) })),
  viewFollowedWatchlist: (viewedFollowedId) => set({ viewedFollowedId }),
});

/** List shown in the watchlist panel: a followed one being viewed, else my active list. */
export function selectShownWatchlist(
  s: Pick<WatchlistsSlice, 'watchlists' | 'activeWatchlistId' | 'followedWatchlists' | 'viewedFollowedId'>,
): { list: Watchlist; followed: FollowedWatchlist | null } {
  const followed = s.viewedFollowedId ? s.followedWatchlists.find((w) => w.id === s.viewedFollowedId) ?? null : null;
  if (followed) return { list: { id: followed.id, name: followed.name, symbols: followed.symbols }, followed };
  return { list: selectActiveWatchlist(s), followed: null };
}

/**
 * Up to `limit` lists for quick switching: the active one first, then the most
 * recently opened, topped up with the remaining lists in their saved order.
 */
export function selectRecentWatchlists(
  s: Pick<WatchlistsSlice, 'watchlists' | 'activeWatchlistId' | 'recentWatchlistIds'>,
  limit: number,
): Watchlist[] {
  const byId = new Map(s.watchlists.map((w) => [w.id, w]));
  const ids = [s.activeWatchlistId, ...s.recentWatchlistIds, ...s.watchlists.map((w) => w.id)];
  const out: Watchlist[] = [];
  const seen = new Set<string>();
  for (const id of ids) {
    const w = byId.get(id);
    if (!w || seen.has(id)) continue;
    seen.add(id);
    out.push(w);
    if (out.length >= limit) break;
  }
  return out;
}

/** Active list (falls back to the first one, so it always exists). */
export function selectActiveWatchlist(s: Pick<WatchlistsSlice, 'watchlists' | 'activeWatchlistId'>): Watchlist {
  return s.watchlists.find((w) => w.id === s.activeWatchlistId) ?? s.watchlists[0] ?? DEFAULT_LISTS[0];
}

/**
 * Saved state from before multiple lists held one `watchlist` array.
 * Converts it in place to `watchlists` + `activeWatchlistId` and drops invalid shapes.
 */
export function migrateWatchlists<T extends Record<string, unknown>>(saved: T): T {
  const s = saved as Record<string, unknown>;
  if (Array.isArray(s.watchlist)) {
    if (!Array.isArray(s.watchlists)) {
      s.watchlists = [{ id: 'default', name: DEFAULT_WATCHLIST_NAME, symbols: s.watchlist }];
      s.activeWatchlistId = 'default';
    }
    delete s.watchlist;
  }
  if ('watchlists' in s && (!Array.isArray(s.watchlists) || s.watchlists.length === 0)) {
    delete s.watchlists;
    delete s.activeWatchlistId;
  }
  return saved;
}
