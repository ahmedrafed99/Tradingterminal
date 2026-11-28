import { useStore } from '../../store/useStore';
import type { Contract } from '../../services/marketDataService';
import { RADIUS } from '../../constants/layout';
import { analysisName, instrumentKeyOf } from '../../analyses/analysisScope';
import { Button } from '../shared/Button';

/**
 * Chart-header label with the name of the analysis this chart shows. Hidden until the
 * instrument has more than its Default analysis, so charts look as before for people not
 * using analyses. Click: select this chart and open the Analyses panel.
 */
export function AnalysisLabel({ chartIndex, contract, analysisId }: { chartIndex: number; contract: Contract; analysisId: string | null }) {
  const key = instrumentKeyOf(String(contract.id));
  const hasOthers = useStore((s) => s.analyses.some((a) => a.instrumentKey === key));
  const name = useStore((s) => (analysisId ? analysisName(analysisId, s.analyses) : null));
  if (!hasOthers || !name) return null;

  function open(e: React.MouseEvent) {
    e.stopPropagation();
    const s = useStore.getState();
    s.setSelectedChart(chartIndex);
    s.setAnalysesPanelOpen(true);
  }

  return (
    <Button
      variant="ghost"
      onMouseDown={(e) => e.stopPropagation()}
      onClick={open}
      title="Analysis shown on this chart (click to switch)"
      className="pointer-events-auto shrink-0 whitespace-nowrap text-(--color-text)! hover:bg-(--color-hover-row)!"
      style={{ background: '#00000080', borderRadius: RADIUS.SM, padding: '0 5px', fontSize: 12, lineHeight: '16px' }}
    >
      {name}
    </Button>
  );
}
