import type { Contract } from '../services/marketDataService';
import type { ChartPane } from './slices/chartPanesSlice';
import { newPane } from './slices/chartPanesSlice';
import { getLayout } from '../constants/chartLayouts';

type PanesState = { chartPanes: ChartPane[]; selectedChart: number; layoutId: string };

const EMPTY_PANE = newPane();

/** State of chart `index` (defaults when it doesn't exist yet). */
export const selectPane = (s: PanesState, index: number): ChartPane => s.chartPanes[index] ?? EMPTY_PANE;

/** The selected chart — what the toolbar, order panel and side panels act on. */
export const selectActivePane = (s: PanesState): ChartPane => selectPane(s, s.selectedChart);
export const selectActiveContract = (s: PanesState): Contract | null => selectActivePane(s).contract;
export const selectActiveTimeframe = (s: PanesState) => selectActivePane(s).timeframe;

/** Number of charts on screen in the current layout. */
export const selectVisibleChartCount = (s: PanesState): number => getLayout(s.layoutId).count;

/** Instruments of every chart on screen (non-reactive helper — call from getState / effects). */
export function visibleContracts(s: PanesState): Contract[] {
  const out: Contract[] = [];
  const n = selectVisibleChartCount(s);
  for (let i = 0; i < n; i++) {
    const c = s.chartPanes[i]?.contract;
    if (c && !out.some((o) => o.id === c.id)) out.push(c);
  }
  return out;
}

/** Stable string key of the on-screen instruments — use as a reactive selector + effect dep. */
export const selectVisibleContractIds = (s: PanesState): string =>
  visibleContracts(s).map((c) => c.id).join('|');
