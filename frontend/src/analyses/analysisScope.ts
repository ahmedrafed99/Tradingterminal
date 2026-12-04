import type { Drawing } from '../types/drawing';
import type { ChartPane } from '../store/slices/chartPanesSlice';
import type { Contract } from '../services/marketDataService';
import { isViewOnlyId } from '../utils/viewOnly';
import { brokerOfContract } from '../constants/brokers';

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
  /** Folder it sits in (mine); a shared folder's people get it automatically. */
  folderId?: string | null;
}

/** A folder of my analyses (saved with my settings). Shared once it has people. */
export interface AnalysisFolder {
  id: string;
  name: string;
  createdAt: number;
}

/** A shared folder as the server sends it to its owner. */
export interface SharedFolder {
  id: string;
  name: string;
  members: AnalysisMember[];
  invites: { email: string; role: Exclude<AnalysisRole, 'owner'> }[];
  analysisIds: string[];
}

export type AnalysisRole = 'owner' | 'editor' | 'viewer';
/** 'all': editors change anyone's drawings; 'own': each person's drawings are locked to others (owner included). */
export type EditMode = 'all' | 'own';

export interface AnalysisMember {
  userId: number;
  email: string;
  role: AnalysisRole;
  addedAt: number;
}

/** A shared analysis as the server sends it to one member. Lives on the server, not in settings. */
export interface SharedAnalysis extends Analysis {
  ownerId: number;
  editMode: EditMode;
  myRole: AnalysisRole;
  members: AnalysisMember[];
  /** Pending invites to emails without an account yet (owner only). */
  invites: { email: string; role: Exclude<AnalysisRole, 'owner'> }[];
  updatedAt: number;
  /** Name of the shared folder it's in (shown to the people it's shared with). */
  folderName?: string | null;
  /**
   * Set on the view-only drawings of a watchlist I follow (id of that list). They're made up
   * locally from the list, not a server analysis: no sync, no leave, no sharing.
   */
  followOf?: string;
}

/** Id of the view-only analysis holding a followed list's drawings for one instrument. */
export function followAnalysisId(listId: string, instrumentKey: string): string {
  return `wl:${listId}:${instrumentKey}`;
}

/** The two lists every analysis lookup needs. */
export interface AnalysesSource {
  analyses: Analysis[];
  sharedAnalyses: SharedAnalysis[];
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

export function findAnalysis(id: string, s: AnalysesSource): Analysis | SharedAnalysis | undefined {
  return s.sharedAnalyses.find((a) => a.id === id) ?? s.analyses.find((a) => a.id === id);
}

export function findShared(id: string, s: Pick<AnalysesSource, 'sharedAnalyses'>): SharedAnalysis | undefined {
  return s.sharedAnalyses.find((a) => a.id === id);
}

/**
 * Analysis a chart shows: its chosen one when it exists and matches the chart's instrument,
 * otherwise that instrument's Default. Null when the chart has no instrument.
 */
export function paneAnalysisId(pane: Pick<ChartPane, 'contract' | 'analysisId'> | undefined, s: AnalysesSource): string | null {
  if (!pane?.contract) return null;
  const key = instrumentKeyOf(String(pane.contract.id));
  const chosen = pane.analysisId ? findAnalysis(pane.analysisId, s) : undefined;
  return chosen && chosen.instrumentKey === key ? chosen.id : defaultAnalysisId(key);
}

/** Drawings of one analysis, minus the authors this person has hidden. */
export function drawingsOfAnalysis(drawings: Drawing[], analysisId: string | null, hiddenAuthors?: number[]): Drawing[] {
  if (!analysisId) return [];
  return drawings.filter((d) => drawingAnalysisId(d) === analysisId
    && !(hiddenAuthors && d.authorId != null && hiddenAuthors.includes(d.authorId)));
}

/** Display name of an analysis id (Default ones aren't stored). */
export function analysisName(id: string, s: AnalysesSource): string {
  if (isDefaultAnalysisId(id)) return DEFAULT_ANALYSIS_NAME;
  return findAnalysis(id, s)?.name ?? DEFAULT_ANALYSIS_NAME;
}

/** Short instrument name for display (futures without the month code: MNQZ25 → MNQ). */
export function instrumentLabel(contract: Contract): string {
  return isViewOnlyId(contract.id) || brokerOfContract(contract.id)
    ? contract.name
    : contract.name.replace(/[FGHJKMNQUVXZ]\d{2}$/, '');
}

/** Fields that place a new drawing in a chart's analysis. Default drawings carry no analysisId. */
export function drawingScopeFields(contractId: string, analysisId: string | null): Pick<Drawing, 'contractId' | 'analysisId'> {
  return analysisId && !isDefaultAnalysisId(analysisId) ? { contractId, analysisId } : { contractId };
}

// ---------------------------------------------------------------------------
// Access (mirrors backend/src/analyses/analysisAccess.ts — the server has the final say)
// ---------------------------------------------------------------------------

/** Whether this person may add drawings to an analysis (private ones: always). */
export function canAddTo(analysisId: string, s: Pick<AnalysesSource, 'sharedAnalyses'>): boolean {
  const a = findShared(analysisId, s);
  return !a || a.myRole !== 'viewer';
}

/** Whether this person may change or delete a drawing (locks from roles and the editing mode). */
export function canEditDrawing(d: Pick<Drawing, 'analysisId' | 'contractId' | 'authorId'>, s: Pick<AnalysesSource, 'sharedAnalyses'>, myUserId: number | null): boolean {
  const a = findShared(drawingAnalysisId(d), s);
  if (!a) return true;
  if (a.myRole === 'viewer') return false;
  return a.editMode === 'all' || d.authorId == null || d.authorId === myUserId;
}

/** Stable per-person color (dots, handles, author tag). */
const PERSON_COLORS = ['#2962ff', '#f5a623', '#ab47bc', '#26c6da', '#ec407a', '#66bb6a', '#ff7043', '#8d6e63'];
export function personColor(userId: number): string {
  return PERSON_COLORS[Math.abs(userId) % PERSON_COLORS.length];
}
