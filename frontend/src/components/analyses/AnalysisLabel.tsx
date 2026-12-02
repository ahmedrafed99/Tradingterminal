import { useStore } from '../../store/useStore';
import type { Contract } from '../../services/marketDataService';
import { RADIUS } from '../../constants/layout';
import { analysisName, findShared, instrumentKeyOf } from '../../analyses/analysisScope';
import { Button } from '../shared/Button';
import { AnalysesIcon } from '../icons/AnalysesIcon';
import { highlightSidePanel } from '../side-panel/sidePanelHighlight';
import { PeopleDots } from './AnalysisRow';

/**
 * Chart-header label with the name of the analysis this chart shows (people dots when shared).
 * Hidden until the instrument has more than its Default analysis, so charts look as before for
 * people not using analyses. Click: select this chart and open the Analyses panel; if it's
 * already open for this chart, the panel glows instead.
 */
export function AnalysisLabel({ chartIndex, contract, analysisId }: { chartIndex: number; contract: Contract; analysisId: string | null }) {
  const key = instrumentKeyOf(String(contract.id));
  const hasOthers = useStore((s) => s.analyses.some((a) => a.instrumentKey === key) || s.sharedAnalyses.some((a) => a.instrumentKey === key));
  const name = useStore((s) => (analysisId ? analysisName(analysisId, s) : null));
  const shared = useStore((s) => (analysisId ? findShared(analysisId, s) : undefined));
  if (!hasOthers || !name) return null;

  function open(e: React.MouseEvent) {
    e.stopPropagation();
    const s = useStore.getState();
    // Already showing this chart's analyses: nothing would change, so point at the panel
    if (s.analysesPanelOpen && s.selectedChart === chartIndex) { highlightSidePanel(); return; }
    s.setSelectedChart(chartIndex);
    s.setAnalysesPanelOpen(true);
  }

  return (
    <Button
      variant="ghost"
      onMouseDown={(e) => e.stopPropagation()}
      onClick={open}
      title={shared ? `Shared analysis · ${shared.members.length} ${shared.members.length === 1 ? 'person' : 'people'}${shared.myRole === 'viewer' ? ' · view only' : ''}` : 'Analysis shown on this chart (click to switch)'}
      // No border at rest; it appears on hover (inline `border` cleared so the classes decide)
      className="pointer-events-auto shrink-0 whitespace-nowrap border border-transparent hover:border-(--color-border) text-(--color-text)! hover:bg-(--color-hover-soft)!"
      style={{ border: undefined, background: '#00000080', borderRadius: RADIUS.SM, padding: '0 5px', fontSize: 12, lineHeight: '16px', gap: 6 }}
    >
      <AnalysesIcon size={13} className="shrink-0" />
      {name}
      {shared && <PeopleDots a={shared} />}
      {shared?.myRole === 'viewer' && <span className="text-(--color-text-muted)">· view only</span>}
    </Button>
  );
}
