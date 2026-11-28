import api from './api';
import type { Drawing } from '../types/drawing';
import type { Contract } from './marketDataService';
import type { AnalysisRole, EditMode, SharedAnalysis, SharedFolder } from '../analyses/analysisScope';

/** One drawing of a shared analysis as the server stores it. */
export interface RemoteDrawing {
  id: string;
  analysisId: string;
  authorId: number;
  data: Drawing;
  version: number;
  updatedBy: number;
  updatedAt: number;
}

const enc = encodeURIComponent;

/** Shared analyses API (backend/src/routes/analysisRoutes.ts). Signed-in accounts only. */
export const analysisService = {
  async list(): Promise<SharedAnalysis[]> {
    const res = await api.get('/analyses');
    return res.data.data ?? [];
  },

  /** Turns a private analysis into a shared one (uploads its drawings); the caller becomes owner. */
  async share(a: { id: string; name: string; instrumentKey: string; contract: Contract; createdAt: number; folderId?: string | null }, drawings: Drawing[]): Promise<SharedAnalysis> {
    const res = await api.post(`/analyses/${enc(a.id)}/share`, {
      name: a.name,
      instrumentKey: a.instrumentKey,
      contract: a.contract,
      createdAt: a.createdAt,
      folderId: a.folderId ?? null,
      drawings,
    });
    return res.data.data;
  },

  async update(id: string, patch: { name?: string; editMode?: EditMode; folderId?: string | null }): Promise<SharedAnalysis> {
    const res = await api.patch(`/analyses/${enc(id)}`, patch);
    return res.data.data;
  },

  async remove(id: string): Promise<void> {
    await api.delete(`/analyses/${enc(id)}`);
  },

  async leave(id: string): Promise<void> {
    await api.post(`/analyses/${enc(id)}/leave`);
  },

  async addMember(id: string, email: string, role: Exclude<AnalysisRole, 'owner'>): Promise<SharedAnalysis> {
    const res = await api.post(`/analyses/${enc(id)}/members`, { email, role });
    return res.data.data;
  },

  /** Invites one person to several of my analyses at once (one notice, one email). */
  async addMemberToMany(ids: string[], email: string, role: Exclude<AnalysisRole, 'owner'>): Promise<{ analyses: SharedAnalysis[]; added: number; skipped: number; full: number }> {
    const res = await api.post('/analyses/members/batch', { analysisIds: ids, email, role });
    return { analyses: res.data.data ?? [], added: res.data.added ?? 0, skipped: res.data.skipped ?? 0, full: res.data.full ?? 0 };
  },

  /** Removes one person from every analysis I own. */
  async removeFromAll(userId: number): Promise<SharedAnalysis[]> {
    const res = await api.delete(`/analyses/members/${userId}/all`);
    return res.data.data ?? [];
  },

  async setRole(id: string, userId: number, role: Exclude<AnalysisRole, 'owner'>): Promise<SharedAnalysis> {
    const res = await api.patch(`/analyses/${enc(id)}/members/${userId}`, { role });
    return res.data.data;
  },

  async removeMember(id: string, userId: number): Promise<SharedAnalysis> {
    const res = await api.delete(`/analyses/${enc(id)}/members/${userId}`);
    return res.data.data;
  },

  async cancelInvite(id: string, email: string): Promise<SharedAnalysis> {
    const res = await api.delete(`/analyses/${enc(id)}/invites/${enc(email)}`);
    return res.data.data;
  },

  async drawings(id: string): Promise<RemoteDrawing[]> {
    const res = await api.get(`/analyses/${enc(id)}/drawings`);
    return res.data.data ?? [];
  },

  async putDrawing(id: string, d: Drawing): Promise<RemoteDrawing> {
    const res = await api.put(`/analyses/${enc(id)}/drawings/${enc(d.id)}`, { data: d });
    return res.data.data;
  },

  async deleteDrawing(id: string, drawingId: string): Promise<void> {
    await api.delete(`/analyses/${enc(id)}/drawings/${enc(drawingId)}`);
  },

  // --- Shared folders (owner) ---

  async folders(): Promise<SharedFolder[]> {
    const res = await api.get('/analyses/folders');
    return res.data.data ?? [];
  },

  async shareFolder(id: string, name: string): Promise<SharedFolder> {
    const res = await api.post(`/analyses/folders/${enc(id)}/share`, { name });
    return res.data.data;
  },

  async renameFolder(id: string, name: string): Promise<SharedFolder> {
    const res = await api.patch(`/analyses/folders/${enc(id)}`, { name });
    return res.data.data;
  },

  async unshareFolder(id: string): Promise<void> {
    await api.delete(`/analyses/folders/${enc(id)}`);
  },

  async addFolderMember(id: string, email: string, role: Exclude<AnalysisRole, 'owner'>): Promise<SharedFolder> {
    const res = await api.post(`/analyses/folders/${enc(id)}/members`, { email, role });
    return res.data.data;
  },

  async setFolderRole(id: string, userId: number, role: Exclude<AnalysisRole, 'owner'>): Promise<SharedFolder> {
    const res = await api.patch(`/analyses/folders/${enc(id)}/members/${userId}`, { role });
    return res.data.data;
  },

  async removeFolderMember(id: string, userId: number): Promise<SharedFolder> {
    const res = await api.delete(`/analyses/folders/${enc(id)}/members/${userId}`);
    return res.data.data;
  },

  async cancelFolderInvite(id: string, email: string): Promise<SharedFolder> {
    const res = await api.delete(`/analyses/folders/${enc(id)}/invites/${enc(email)}`);
    return res.data.data;
  },

  /** This user's live stream for every shared analysis they're in. */
  connect(): EventSource {
    return new EventSource('/analyses/events', { withCredentials: true });
  },
};

/** Store shape of a server drawing (author attached). */
export function fromRemote(r: RemoteDrawing): Drawing {
  return { ...r.data, id: r.id, analysisId: r.analysisId, authorId: r.authorId } as Drawing;
}
