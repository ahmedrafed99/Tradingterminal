import type { Contract } from '../services/marketDataService';
import type { ChartId } from '../components/chart/hooks/types';
import { useStore } from '../store/useStore';
import { defaultAnalysisId, instrumentKeyOf, paneAnalysisId } from './analysisScope';

/** Analysis a chart shows. The Strategy Lab chart always uses its instrument's Default. */
export function useChartAnalysisId(chartId: ChartId, contract: Contract | null): string | null {
  return useStore((s) => (chartId === 'backtest'
    ? (contract ? defaultAnalysisId(instrumentKeyOf(String(contract.id))) : null)
    : paneAnalysisId(s.chartPanes[chartId], s.analyses)));
}
