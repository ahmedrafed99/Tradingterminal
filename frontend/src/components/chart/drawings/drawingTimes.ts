import type { Drawing } from '../../../types/drawing';

/**
 * Earliest bar time (unix seconds) a drawing needs the chart to have data for
 * in order to be positioned, or null when it renders without one.
 *
 * The chart can only convert a time to an x coordinate for bars it holds, so
 * the rendered bar window must reach back to this time.
 */
export function earliestDrawingTime(d: Drawing): number | null {
  switch (d.type) {
    case 'hline':
      // A missing start coordinate just draws the line from the left edge.
      return d.extendLeft ? null : d.startTime || null;
    case 'vline':
    case 'marker':
      return d.time;
    case 'rect':
    case 'oval':
    case 'fib':
      return Math.min(
        d.p1.anchorTime ?? d.p1.time,
        d.p2.anchorTime ?? d.p2.time,
      );
    case 'ruler':
      return Math.min(d.p1.time, d.p2.time);
    case 'arrowpath':
    case 'freedraw':
    case 'position':
      return d.anchorTime;
    case 'frvp':
      return d.t2 != null ? Math.min(d.anchorTime, d.t2) : d.anchorTime;
  }
}

/** Earliest time any of these drawings needs (see earliestDrawingTime), or null. */
export function earliestTimeOfDrawings(drawings: Drawing[]): number | null {
  let min: number | null = null;
  for (const d of drawings) {
    const t = earliestDrawingTime(d);
    if (t != null && isFinite(t) && (min === null || t < min)) min = t;
  }
  return min;
}
