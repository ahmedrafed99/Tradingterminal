import type { Analysis } from '../../analyses/analysisScope';
import { drawingAnalysisId, instrumentKeyOf } from '../../analyses/analysisScope';
import type { Contract } from '../../services/marketDataService';
import type { Drawing } from '../../types/drawing';
import type { ChartPane } from './chartPanesSlice';

/**
 * Private analyses (docs/shared/analyses/). The Default analysis of each instrument is derived,
 * not stored, so only the extra ones live here.
 */
export interface AnalysesSlice {
  analyses: Analysis[];
  /** Creates an analysis on the contract's instrument and returns its id. */
  createAnalysis: (contract: Contract, name: string) => string;
  renameAnalysis: (id: string, name: string) => void;
  /** Deletes an analysis with its drawings; charts showing it go back to Default. */
  deleteAnalysis: (id: string) => void;
}

/** The slice reads drawings and charts too, so its setter sees the whole store. */
type Root = AnalysesSlice & { drawings: Drawing[]; selectedDrawingIds: string[]; chartPanes: ChartPane[] };
type Set = {
  (partial: Partial<Root>): void;
  (fn: (s: Root) => Partial<Root>): void;
};

export const createAnalysesSlice = (set: Set): AnalysesSlice => ({
  analyses: [],

  createAnalysis: (contract, name) => {
    const id = crypto.randomUUID();
    const instrumentKey = instrumentKeyOf(String(contract.id));
    set((s) => ({ analyses: [...s.analyses, { id, instrumentKey, name, createdAt: Date.now(), contract }] }));
    return id;
  },

  renameAnalysis: (id, name) =>
    set((s) => ({ analyses: s.analyses.map((a) => (a.id === id ? { ...a, name } : a)) })),

  deleteAnalysis: (id) =>
    set((s) => {
      const removed = new Set(s.drawings.filter((d) => drawingAnalysisId(d) === id).map((d) => d.id));
      return {
        analyses: s.analyses.filter((a) => a.id !== id),
        drawings: s.drawings.filter((d) => !removed.has(d.id)),
        selectedDrawingIds: s.selectedDrawingIds.filter((x) => !removed.has(x)),
        chartPanes: s.chartPanes.map((p) => {
          if (p.analysisId !== id) return p;
          const { analysisId: _drop, ...rest } = p;
          return rest;
        }),
      };
    }),
});
