import { useEffect } from 'react';
import { useStore } from '../../../../store/useStore';
import type { StudyInstance } from '../../../../store/slices/chartPanesSlice';
import type { ChartId } from '../../hooks/types';
import type { StudiesController } from './StudiesController';

const NONE: StudyInstance[] = [];

/** Keeps the chart's studies controller in step with the studies saved for this chart. */
export function useChartStudies(controller: React.RefObject<StudiesController | null>, chartId: ChartId): void {
  const studies = useStore((s) => (chartId === 'backtest' ? NONE : s.chartPanes[chartId]?.studies ?? NONE));
  useEffect(() => {
    controller.current?.setStudies(studies);
  }, [controller, studies, chartId]);
}
