import type { Analysis, AnalysisFolder, SharedAnalysis, SharedFolder } from '../../analyses/analysisScope';
import { drawingAnalysisId, instrumentKeyOf } from '../../analyses/analysisScope';
import type { Contract } from '../../services/marketDataService';
import type { Drawing } from '../../types/drawing';
import type { ChartPane } from './chartPanesSlice';

/**
 * Analyses (docs/shared/analyses/). The Default analysis of each instrument is derived, not stored.
 * - `analyses`: private ones, saved with the account's settings.
 * - `sharedAnalyses`: shared ones, loaded from the server (never saved in settings).
 *   Their drawings live in `drawings` too, but are left out of browser storage and settings saves.
 */
export interface AnalysesSlice {
  analyses: Analysis[];
  sharedAnalyses: SharedAnalysis[];
  /** Per shared analysis: authors whose drawings this person has hidden (personal). */
  hiddenAuthors: Record<string, number[]>;
  /** Creates a private analysis on the contract's instrument and returns its id. */
  createAnalysis: (contract: Contract, name: string) => string;
  /** New private analysis with a copy of another one's drawings (Default included); returns its id. */
  duplicateAnalysis: (sourceId: string, contract: Contract, name: string) => string;
  renameAnalysis: (id: string, name: string) => void;
  /** Deletes a private analysis with its drawings; charts showing it go back to Default. */
  deleteAnalysis: (id: string) => void;
  setSharedAnalyses: (list: SharedAnalysis[]) => void;
  /** Adds or refreshes one shared analysis; a private one with the same id becomes shared. */
  upsertSharedAnalysis: (a: SharedAnalysis) => void;
  /** Forgets a shared analysis locally (access removed, left, deleted): its drawings go too. */
  dropSharedAnalysis: (id: string) => void;
  /** Replaces the drawings of one analysis (server load). */
  replaceAnalysisDrawings: (analysisId: string, drawings: Drawing[]) => void;
  toggleHiddenAuthor: (analysisId: string, userId: number) => void;
  /** My folders of analyses (saved with settings). */
  analysisFolders: AnalysisFolder[];
  /** My folders that are shared (from the server: people, invites). */
  sharedFolders: SharedFolder[];
  /** Hand-made order of analyses and folders in the panel (personal; ids not listed come after). */
  analysisOrder: string[];
  setAnalysisOrder: (ids: string[]) => void;
  /** Folders that are open in the panel (personal). */
  openFolderIds: string[];
  createFolder: (name: string) => string;
  renameFolder: (id: string, name: string) => void;
  /** Removes the folder; its private analyses move out (shared ones are moved by the caller). */
  deleteFolder: (id: string) => void;
  /** Puts a private analysis in a folder (null: no folder). */
  setAnalysisFolder: (id: string, folderId: string | null) => void;
  toggleFolderOpen: (id: string, open?: boolean) => void;
  setSharedFolders: (list: SharedFolder[]) => void;
  upsertSharedFolder: (f: SharedFolder) => void;
  dropSharedFolder: (id: string) => void;
  /** Email me when someone shares an analysis with me (the server reads it from the settings document). */
  analysisInviteEmails: boolean;
  setAnalysisInviteEmails: (on: boolean) => void;
  /** Ask before deleting a private analysis (turned off by "Don't ask again"; back on in Settings). */
  confirmAnalysisDelete: boolean;
  setConfirmAnalysisDelete: (on: boolean) => void;
}

/** The slice reads drawings and charts too, so its setter sees the whole store. */
type Root = AnalysesSlice & { drawings: Drawing[]; selectedDrawingIds: string[]; chartPanes: ChartPane[] };
type Set = {
  (partial: Partial<Root>): void;
  (fn: (s: Root) => Partial<Root>): void;
};

/** State without an analysis' drawings and without charts pointing at it. */
function withoutAnalysis(s: Root, id: string): Partial<Root> {
  const removed = new Set(s.drawings.filter((d) => drawingAnalysisId(d) === id).map((d) => d.id));
  return {
    drawings: s.drawings.filter((d) => !removed.has(d.id)),
    selectedDrawingIds: s.selectedDrawingIds.filter((x) => !removed.has(x)),
    chartPanes: s.chartPanes.map((p) => {
      if (p.analysisId !== id) return p;
      const { analysisId: _drop, ...rest } = p;
      return rest;
    }),
  };
}

export const createAnalysesSlice = (set: Set): AnalysesSlice => ({
  analyses: [],
  sharedAnalyses: [],
  hiddenAuthors: {},
  analysisInviteEmails: true,
  setAnalysisInviteEmails: (analysisInviteEmails) => set({ analysisInviteEmails }),
  confirmAnalysisDelete: true,
  setConfirmAnalysisDelete: (confirmAnalysisDelete) => set({ confirmAnalysisDelete }),

  createAnalysis: (contract, name) => {
    const id = crypto.randomUUID();
    const instrumentKey = instrumentKeyOf(String(contract.id));
    set((s) => ({ analyses: [...s.analyses, { id, instrumentKey, name, createdAt: Date.now(), contract }] }));
    return id;
  },

  duplicateAnalysis: (sourceId, contract, name) => {
    const id = crypto.randomUUID();
    const instrumentKey = instrumentKeyOf(String(contract.id));
    set((s) => {
      const copies = s.drawings
        .filter((d) => drawingAnalysisId(d) === sourceId)
        .map((d) => {
          const { authorId: _author, ...rest } = d;
          return { ...rest, id: crypto.randomUUID(), analysisId: id } as Drawing;
        });
      return {
        analyses: [...s.analyses, { id, instrumentKey, name, createdAt: Date.now(), contract }],
        drawings: [...s.drawings, ...copies],
      };
    });
    return id;
  },

  renameAnalysis: (id, name) =>
    set((s) => ({ analyses: s.analyses.map((a) => (a.id === id ? { ...a, name } : a)) })),

  deleteAnalysis: (id) =>
    set((s) => ({ ...withoutAnalysis(s, id), analyses: s.analyses.filter((a) => a.id !== id) })),

  setSharedAnalyses: (list) =>
    set((s) => {
      const ids = new Set(list.map((a) => a.id));
      // Followed lists' view-only drawings aren't server analyses: keep them
      return { sharedAnalyses: [...list, ...s.sharedAnalyses.filter((a) => a.followOf)], analyses: s.analyses.filter((a) => !ids.has(a.id)) };
    }),

  upsertSharedAnalysis: (a) =>
    set((s) => ({
      sharedAnalyses: s.sharedAnalyses.some((x) => x.id === a.id)
        ? s.sharedAnalyses.map((x) => (x.id === a.id ? a : x))
        : [...s.sharedAnalyses, a],
      analyses: s.analyses.filter((x) => x.id !== a.id),
    })),

  dropSharedAnalysis: (id) =>
    set((s) => {
      const { [id]: _hidden, ...hiddenAuthors } = s.hiddenAuthors;
      return { ...withoutAnalysis(s, id), sharedAnalyses: s.sharedAnalyses.filter((a) => a.id !== id), hiddenAuthors };
    }),

  replaceAnalysisDrawings: (analysisId, drawings) =>
    set((s) => {
      const keep = s.drawings.filter((d) => drawingAnalysisId(d) !== analysisId);
      const ids = new Set(drawings.map((d) => d.id));
      return {
        drawings: [...keep, ...drawings],
        selectedDrawingIds: s.selectedDrawingIds.filter((x) => ids.has(x) || keep.some((d) => d.id === x)),
      };
    }),

  toggleHiddenAuthor: (analysisId, userId) =>
    set((s) => {
      const cur = s.hiddenAuthors[analysisId] ?? [];
      const next = cur.includes(userId) ? cur.filter((x) => x !== userId) : [...cur, userId];
      return { hiddenAuthors: { ...s.hiddenAuthors, [analysisId]: next } };
    }),

  analysisFolders: [],
  sharedFolders: [],
  openFolderIds: [],
  analysisOrder: [],
  setAnalysisOrder: (analysisOrder) => set({ analysisOrder }),
  createFolder: (name) => {
    const id = crypto.randomUUID();
    set((s) => ({ analysisFolders: [...s.analysisFolders, { id, name, createdAt: Date.now() }], openFolderIds: [...s.openFolderIds, id] }));
    return id;
  },
  renameFolder: (id, name) => set((s) => ({ analysisFolders: s.analysisFolders.map((f) => (f.id === id ? { ...f, name } : f)) })),
  deleteFolder: (id) =>
    set((s) => ({
      analysisFolders: s.analysisFolders.filter((f) => f.id !== id),
      analyses: s.analyses.map((a) => (a.folderId === id ? { ...a, folderId: null } : a)),
      openFolderIds: s.openFolderIds.filter((x) => x !== id),
      sharedFolders: s.sharedFolders.filter((f) => f.id !== id),
    })),
  setAnalysisFolder: (id, folderId) => set((s) => ({ analyses: s.analyses.map((a) => (a.id === id ? { ...a, folderId } : a)) })),
  toggleFolderOpen: (id, open) =>
    set((s) => {
      const isOpen = s.openFolderIds.includes(id);
      const next = open ?? !isOpen;
      if (next === isOpen) return {};
      return { openFolderIds: next ? [...s.openFolderIds, id] : s.openFolderIds.filter((x) => x !== id) };
    }),
  setSharedFolders: (sharedFolders) => set({ sharedFolders }),
  upsertSharedFolder: (f) =>
    set((s) => ({
      sharedFolders: s.sharedFolders.some((x) => x.id === f.id) ? s.sharedFolders.map((x) => (x.id === f.id ? f : x)) : [...s.sharedFolders, f],
    })),
  dropSharedFolder: (id) => set((s) => ({ sharedFolders: s.sharedFolders.filter((f) => f.id !== id) })),
});
