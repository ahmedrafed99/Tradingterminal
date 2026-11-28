import type { Drawing } from '../types/drawing';
import { drawingAnalysisId, type SharedAnalysis } from './analysisScope';

/**
 * Drawings that belong to this person's own storage (Default + private analyses).
 * Shared analyses' drawings are left out: the server is their source of truth.
 */
export function personalDrawings(s: { drawings: Drawing[]; sharedAnalyses: SharedAnalysis[] }): Drawing[] {
  if (s.sharedAnalyses.length === 0) return s.drawings;
  const shared = new Set(s.sharedAnalyses.map((a) => a.id));
  return s.drawings.filter((d) => !shared.has(drawingAnalysisId(d)));
}
