import type { Contract } from '../services/marketDataService';
import { marketDataService } from '../services/marketDataService';
import { getLayout, type SplitSizes } from '../constants/chartLayouts';
import {
  LAYOUT_SYNC_DEFAULTS, newPane, normalizePanes,
  type ChartPane, type LayoutSync,
} from '../store/slices/chartPanesSlice';
import { CHART_SETTINGS_DEFAULTS, type ChartSettingsState } from '../store/slices/chartSettingsSlice';
import { isViewOnlyContract } from '../utils/viewOnly';

// ---------------------------------------------------------------------------
// A layout template's content: everything needed to rebuild the chart area.
// Every field of a ChartPane (instrument, timeframe, depth, footprint, and any
// per-chart indicator added later) is carried automatically.
// ---------------------------------------------------------------------------

/**
 * Bump when the snapshot shape changes, and add a step to `upgradeSnapshot`.
 * Stored with every template and share link, so old ones keep loading.
 */
export const TEMPLATE_SCHEMA_VERSION = 1;

type ChartSettings = ChartSettingsState['chartSettings'];

export interface LayoutSnapshot {
  layoutId: string;
  /** One per chart in the layout, in chart-index order. */
  chartPanes: ChartPane[];
  /** Divider positions of this layout. */
  splitSizes: SplitSizes;
  layoutSync: LayoutSync;
  chartSettings: ChartSettings;
}

/** The parts of the store a snapshot is taken from / applied to. */
export interface SnapshotSource {
  layoutId: string;
  chartPanes: ChartPane[];
  layoutSizes: Record<string, SplitSizes>;
  layoutSync: LayoutSync;
  chartSettings: ChartSettings;
}

export function captureSnapshot(s: SnapshotSource): LayoutSnapshot {
  const layout = getLayout(s.layoutId);
  return normalizeSnapshot({
    layoutId: layout.id,
    chartPanes: s.chartPanes.slice(0, layout.count),
    splitSizes: s.layoutSizes[layout.id] ?? {},
    layoutSync: s.layoutSync,
    chartSettings: s.chartSettings,
  });
}

/** Fills missing fields with defaults; pads/trims the panes to the layout's chart count. */
export function normalizeSnapshot(raw: Partial<LayoutSnapshot> | null | undefined): LayoutSnapshot {
  const r = raw ?? {};
  const layout = getLayout(r.layoutId);
  const panes = normalizePanes(r.chartPanes).slice(0, layout.count);
  while (panes.length < layout.count) panes.push(newPane({ contract: panes[0]?.contract, timeframe: panes[0]?.timeframe }));
  return {
    layoutId: layout.id,
    chartPanes: panes,
    splitSizes: r.splitSizes && typeof r.splitSizes === 'object' ? r.splitSizes : {},
    layoutSync: { ...LAYOUT_SYNC_DEFAULTS, ...(r.layoutSync ?? {}) },
    chartSettings: { ...CHART_SETTINGS_DEFAULTS, ...(r.chartSettings ?? {}) },
  };
}

/**
 * Brings a snapshot saved by any app version up to the current shape.
 * Future shape changes add a step here, e.g. `if (version < 2) raw = toV2(raw)`.
 * Snapshots from a newer app version are read leniently (unknown fields dropped).
 */
export function upgradeSnapshot(raw: unknown, version: number): LayoutSnapshot {
  const obj = raw && typeof raw === 'object' ? (raw as Partial<LayoutSnapshot>) : {};
  // Version 1 is the first shape — nothing to convert yet.
  if (version > TEMPLATE_SCHEMA_VERSION) { /* saved by a newer app: read what we understand */ }
  return normalizeSnapshot(obj);
}

// ---------------------------------------------------------------------------
// Comparison + display
// ---------------------------------------------------------------------------

/** Key-order independent JSON, contracts reduced to their id (their other fields can be refreshed). */
function stableStringify(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stableStringify).join(',')}]`;
  if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>;
    return `{${Object.keys(o).sort().map((k) => `${JSON.stringify(k)}:${stableStringify(o[k])}`).join(',')}}`;
  }
  return JSON.stringify(v ?? null);
}

export function snapshotKey(s: LayoutSnapshot): string {
  return stableStringify({ ...s, chartPanes: s.chartPanes.map((p) => ({ ...p, contract: p.contract?.id ?? null })) });
}

export function snapshotsEqual(a: LayoutSnapshot, b: LayoutSnapshot): boolean {
  return snapshotKey(a) === snapshotKey(b);
}

/** e.g. "NQZ5, 1m · MNQZ5, 15m" */
export function summarizeSnapshot(s: LayoutSnapshot): string {
  return s.chartPanes.map((p) => `${p.contract?.name ?? 'Empty'}, ${p.timeframe.label}`).join(' · ');
}

// ---------------------------------------------------------------------------
// Continuous futures: a saved contract rolls to the current front month on load
// ---------------------------------------------------------------------------

/** Broker futures (not view-only exchange data, not crypto) roll over; those get re-resolved. */
export function isRollingContract(c: Contract | null | undefined): c is Contract {
  return !!c && !isViewOnlyContract(c) && c.marketType !== 'crypto';
}

/** Symbol root of a broker futures id, e.g. CON.F.US.MNQ.Z25 → MNQ. */
export function contractRoot(c: Contract): string | null {
  return c.id.split('.')[3] ?? null;
}

/**
 * Returns the panes with each futures contract replaced by its current front month.
 * Panes whose contract can't be resolved (no broker, search failed) are returned unchanged.
 */
export async function resolveFrontMonths(panes: ChartPane[]): Promise<ChartPane[]> {
  const roots = new Set<string>();
  for (const p of panes) {
    if (isRollingContract(p.contract)) {
      const root = contractRoot(p.contract);
      if (root) roots.add(root);
    }
  }
  if (roots.size === 0) return panes;

  const front = new Map<string, Contract>();
  await Promise.all([...roots].map(async (root) => {
    try {
      const results = await marketDataService.searchContracts(root);
      const match = results.find((c) => c.activeContract && contractRoot(c) === root);
      if (match) front.set(root, match);
    } catch { /* no broker / offline: keep the saved contract */ }
  }));

  return panes.map((p) => {
    if (!isRollingContract(p.contract)) return p;
    const root = contractRoot(p.contract);
    const next = root ? front.get(root) : undefined;
    return next && next.id !== p.contract.id ? { ...p, contract: next } : p;
  });
}
