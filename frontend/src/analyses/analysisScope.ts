import type { Drawing } from '../types/drawing';
import type { ChartPane } from '../store/slices/chartPanesSlice';
import type { Contract } from '../services/marketDataService';
import { isViewOnlyId } from '../utils/viewOnly';

/**
 * Analyses: separate named groups of drawings per instrument (docs/shared/analyses/).
 * Every instrument has a Default analysis that is derived, never stored.
 */
export interface Analysis {
  id: string;
  instrumentKey: string;
  name: string;
  createdAt: number;
  /** Contract it was created on: lets the "All" list open it on a chart of another instrument. */
  contract: Contract;
}

export const DEFAULT_ANALYSIS_NAME = 'Default';
const DEFAULT_PREFIX = 'default:';

/**
 * Stable key of the instrument a contract id belongs to. Broker futures use the symbol root
 * (CON.F.US.MNQ.Z25 → MNQ) so drawings and analyses survive the contract roll.
 */
export function instrumentKeyOf(contractId: string): string {
  if (!isViewOnlyId(contractId) && contractId.startsWith('CON.')) {
    const root = contractId.split('.')[3];
    if (root) return `F:${root}`;
  }
  return contractId;
}

export function defaultAnalysisId(instrumentKey: string): string {
  return DEFAULT_PREFIX + instrumentKey;
}

export function isDefaultAnalysisId(id: string): boolean {
  return id.startsWith(DEFAULT_PREFIX);
}

/** Analysis a drawing belongs to (older drawings without one belong to the Default). */
export function drawingAnalysisId(d: Pick<Drawing, 'analysisId' | 'contractId'>): string {
  return d.analysisId ?? defaultAnalysisId(instrumentKeyOf(String(d.contractId)));
}

/**
 * Analysis a chart shows: its chosen one when it exists and matches the chart's instrument,
 * otherwise that instrument's Default. Null when the chart has no instrument.
 */
export function paneAnalysisId(pane: Pick<ChartPane, 'contract' | 'analysisId'> | undefined, analyses: Analysis[]): string | null {
  if (!pane?.contract) return null;
  const key = instrumentKeyOf(String(pane.contract.id));
  const chosen = pane.analysisId;
  if (chosen && analyses.some((a) => a.id === chosen && a.instrumentKey === key)) return chosen;
  return defaultAnalysisId(key);
}

/** Drawings of one analysis. */
export function drawingsOfAnalysis(drawings: Drawing[], analysisId: string | null): Drawing[] {
  if (!analysisId) return [];
  return drawings.filter((d) => drawingAnalysisId(d) === analysisId);
}

/** Display name of an analysis id (Default ones aren't stored). */
export function analysisName(id: string, analyses: Analysis[]): string {
  if (isDefaultAnalysisId(id)) return DEFAULT_ANALYSIS_NAME;
  return analyses.find((a) => a.id === id)?.name ?? DEFAULT_ANALYSIS_NAME;
}

/** Short instrument name for display (futures without the month code: MNQZ25 → MNQ). */
export function instrumentLabel(contract: Contract): string {
  return isViewOnlyId(contract.id) ? contract.name : contract.name.replace(/[FGHJKMNQUVXZ]\d{2}$/, '');
}

/** Fields that place a new drawing in a chart's analysis. Default drawings carry no analysisId. */
export function drawingScopeFields(contractId: string, analysisId: string | null): Pick<Drawing, 'contractId' | 'analysisId'> {
  return analysisId && !isDefaultAnalysisId(analysisId) ? { contractId, analysisId } : { contractId };
}
