import api from './api';
import type { LayoutTemplate } from '../store/slices/layoutTemplatesSlice';

/** Raw template as stored on the server (snapshot not yet upgraded). */
export interface RemoteTemplate extends Omit<LayoutTemplate, 'snapshot'> {
  snapshot: unknown;
}

export interface SharedLayout {
  name: string;
  snapshot: unknown;
  schemaVersion: number;
}

export const layoutTemplateService = {
  async list(): Promise<RemoteTemplate[]> {
    const res = await api.get('/layouts');
    return res.data.data ?? [];
  },

  async save(t: LayoutTemplate): Promise<void> {
    await api.put(`/layouts/${encodeURIComponent(t.id)}`, {
      name: t.name,
      snapshot: t.snapshot,
      schemaVersion: t.schemaVersion,
      createdAt: t.createdAt,
      updatedAt: t.updatedAt,
      lastUsedAt: t.lastUsedAt,
    });
  },

  async remove(id: string): Promise<void> {
    await api.delete(`/layouts/${encodeURIComponent(id)}`);
  },

  /** Creates the share link, or refreshes its frozen copy from the saved template. */
  async share(id: string): Promise<string> {
    const res = await api.post(`/layouts/${encodeURIComponent(id)}/share`);
    return res.data.data.token;
  },

  async unshare(id: string): Promise<void> {
    await api.delete(`/layouts/${encodeURIComponent(id)}/share`);
  },

  async getShared(token: string): Promise<SharedLayout> {
    const res = await api.get(`/layouts/shared/${encodeURIComponent(token)}`);
    return res.data.data;
  },
};
