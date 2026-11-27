import type { LayoutSnapshot } from '../../layoutTemplates/snapshot';

// ---------------------------------------------------------------------------
// Saved chart layout templates. Pure state — saving to the account, applying
// to the charts etc. live in layoutTemplates/templateActions.ts.
// ---------------------------------------------------------------------------

export interface LayoutTemplate {
  id: string;
  name: string;
  snapshot: LayoutSnapshot;
  /** Snapshot shape version it was saved with (see TEMPLATE_SCHEMA_VERSION). */
  schemaVersion: number;
  createdAt: number;
  updatedAt: number;
  lastUsedAt: number;
  /** Share link token while the template is shared. */
  shareToken: string | null;
}

export interface LayoutTemplatesSlice {
  layoutTemplates: LayoutTemplate[];
  /** Account the cached list belongs to (null = guest, kept in this browser only). */
  layoutTemplatesOwner: number | null;
  /** Runtime: the list for the current user/guest is ready. */
  layoutTemplatesLoaded: boolean;
  activeLayoutTemplateId: string | null;
  /** Opened on startup when set. */
  defaultLayoutTemplateId: string | null;
  layoutAutosave: boolean;
  setLayoutTemplates: (list: LayoutTemplate[], owner: number | null) => void;
  upsertLayoutTemplate: (t: LayoutTemplate) => void;
  removeLayoutTemplate: (id: string) => void;
  setActiveLayoutTemplate: (id: string | null) => void;
  setDefaultLayoutTemplate: (id: string | null) => void;
  setLayoutAutosave: (on: boolean) => void;
  setLayoutTemplatesLoaded: (loaded: boolean) => void;
}

type Set = {
  (partial: Partial<LayoutTemplatesSlice>): void;
  (fn: (s: LayoutTemplatesSlice) => Partial<LayoutTemplatesSlice>): void;
};

export const createLayoutTemplatesSlice = (set: Set): LayoutTemplatesSlice => ({
  layoutTemplates: [],
  layoutTemplatesOwner: null,
  layoutTemplatesLoaded: false,
  activeLayoutTemplateId: null,
  defaultLayoutTemplateId: null,
  layoutAutosave: false,

  setLayoutTemplates: (layoutTemplates, layoutTemplatesOwner) => set({ layoutTemplates, layoutTemplatesOwner }),

  upsertLayoutTemplate: (t) =>
    set((s) => {
      const exists = s.layoutTemplates.some((x) => x.id === t.id);
      return {
        layoutTemplates: exists ? s.layoutTemplates.map((x) => (x.id === t.id ? t : x)) : [...s.layoutTemplates, t],
      };
    }),

  removeLayoutTemplate: (id) =>
    set((s) => ({
      layoutTemplates: s.layoutTemplates.filter((t) => t.id !== id),
      activeLayoutTemplateId: s.activeLayoutTemplateId === id ? null : s.activeLayoutTemplateId,
      defaultLayoutTemplateId: s.defaultLayoutTemplateId === id ? null : s.defaultLayoutTemplateId,
    })),

  setActiveLayoutTemplate: (activeLayoutTemplateId) => set({ activeLayoutTemplateId }),
  setDefaultLayoutTemplate: (defaultLayoutTemplateId) => set({ defaultLayoutTemplateId }),
  setLayoutAutosave: (layoutAutosave) => set({ layoutAutosave }),
  setLayoutTemplatesLoaded: (layoutTemplatesLoaded) => set({ layoutTemplatesLoaded }),
});
