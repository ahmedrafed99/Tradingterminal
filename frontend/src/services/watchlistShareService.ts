import api from './api';
import type { Contract } from './marketDataService';
import type { Drawing } from '../types/drawing';

/** A list someone shares with me (follow only). */
export interface FollowedWatchlist {
  id: string;
  name: string;
  symbols: Contract[];
  ownerId: number;
  ownerEmail: string;
  includeDrawings: boolean;
  updatedAt: number;
}

/** One of my lists while it's shared: who follows it, pending invites, its link. */
export interface WatchlistShare {
  id: string;
  name: string;
  includeDrawings: boolean;
  linkToken: string;
  followers: { userId: number; email: string; addedAt: number }[];
  invites: { email: string }[];
  updatedAt: number;
}

const enc = encodeURIComponent;

/** Shared watchlists API (backend/src/routes/watchlistShareRoutes.ts). Signed-in accounts only. */
export const watchlistShareService = {
  async list(): Promise<{ owned: WatchlistShare[]; following: FollowedWatchlist[] }> {
    const res = await api.get('/watchlists');
    return res.data.data ?? { owned: [], following: [] };
  },

  async share(id: string, name: string, symbols: Contract[], includeDrawings: boolean): Promise<WatchlistShare> {
    const res = await api.post(`/watchlists/${enc(id)}/share`, { name, symbols, includeDrawings });
    return res.data.data;
  },

  async update(id: string, patch: { name?: string; symbols?: Contract[]; includeDrawings?: boolean }): Promise<WatchlistShare> {
    const res = await api.patch(`/watchlists/${enc(id)}`, patch);
    return res.data.data;
  },

  async putDrawings(id: string, byKey: Record<string, Drawing[]>): Promise<void> {
    await api.put(`/watchlists/${enc(id)}/drawings`, { byKey });
  },

  async drawings(id: string): Promise<Record<string, Drawing[]>> {
    const res = await api.get(`/watchlists/${enc(id)}/drawings`);
    return res.data.data ?? {};
  },

  async stop(id: string): Promise<void> {
    await api.delete(`/watchlists/${enc(id)}`);
  },

  async addFollower(id: string, email: string): Promise<WatchlistShare> {
    const res = await api.post(`/watchlists/${enc(id)}/followers`, { email });
    return res.data.data;
  },

  async removeFollower(id: string, userId: number): Promise<WatchlistShare> {
    const res = await api.delete(`/watchlists/${enc(id)}/followers/${userId}`);
    return res.data.data;
  },

  async cancelInvite(id: string, email: string): Promise<WatchlistShare> {
    const res = await api.delete(`/watchlists/${enc(id)}/invites/${enc(email)}`);
    return res.data.data;
  },

  /** Follows a list from its link. `ownListId`: set when it's my own list (my id for it). */
  async follow(token: string): Promise<{ list: FollowedWatchlist; ownListId: string | null }> {
    const res = await api.post(`/watchlists/follow/${enc(token)}`);
    return { list: res.data.data, ownListId: res.data.own ? res.data.listId : null };
  },

  async unfollow(id: string): Promise<void> {
    await api.delete(`/watchlists/${enc(id)}/follow`);
  },
};

/** Link that lets anyone signed in follow a list. */
export function watchlistShareUrl(token: string): string {
  return `${window.location.origin}/?watchlist=${encodeURIComponent(token)}`;
}
