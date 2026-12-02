/**
 * Horizontal placement of a position drawing. Its left edge is stored as a bar
 * time plus a whole-bar offset, so it can also start right of the latest candle.
 */
import { MismatchDirection, type IChartApiBase, type ISeriesApi, type SeriesType, type Time } from 'lightweight-charts';
import type { PositionDrawing } from '../../../types/drawing';

/** Logical bar index of the left edge; null while the chart has no data. */
export function leftLogical(chart: IChartApiBase<Time>, d: Pick<PositionDrawing, 'anchorTime' | 'barOffset'>): number | null {
  const index = chart.timeScale().timeToIndex(d.anchorTime as unknown as Time, true);
  return index === null ? null : (index as number) + d.barOffset;
}

/** Anchor fields for a left edge at the given logical index. */
export function anchorAtLogical(
  chart: IChartApiBase<Time>,
  series: ISeriesApi<SeriesType, Time>,
  logical: number,
): Pick<PositionDrawing, 'anchorTime' | 'barOffset'> | null {
  const index = Math.round(logical);
  const bar = series.dataByIndex(index, MismatchDirection.NearestLeft)
    ?? series.dataByIndex(index, MismatchDirection.NearestRight);
  if (!bar) return null;
  const barIndex = chart.timeScale().timeToIndex(bar.time, true);
  if (barIndex === null) return null;
  return { anchorTime: bar.time as unknown as number, barOffset: index - (barIndex as number) };
}
