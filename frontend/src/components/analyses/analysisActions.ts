import { useStore } from '../../store/useStore';
import { newPane } from '../../store/slices/chartPanesSlice';
import { resolveFrontMonths } from '../../layoutTemplates/snapshot';
import { instrumentKeyOf, isDefaultAnalysisId, type Analysis } from '../../analyses/analysisScope';

/**
 * Opens an analysis on a chart. If the chart shows another instrument, it switches to the
 * analysis's instrument first (futures roll to the current front month).
 */
export async function openAnalysisOnChart(chartIndex: number, analysisId: string, analysis?: Analysis): Promise<void> {
  const s = useStore.getState();
  const pane = s.chartPanes[chartIndex];
  if (analysis && (!pane?.contract || instrumentKeyOf(String(pane.contract.id)) !== analysis.instrumentKey)) {
    const [resolved] = await resolveFrontMonths([newPane({ contract: analysis.contract })]);
    if (resolved.contract) useStore.getState().setChartContract(chartIndex, resolved.contract);
  }
  useStore.getState().setChartAnalysis(chartIndex, isDefaultAnalysisId(analysisId) ? undefined : analysisId);
}
