import { useStore } from '../store/useStore';
import { getLayout } from '../constants/chartLayouts';
import { barsCacheKey, getLiveBars } from '../components/chart/sharedBarsCache';

/**
 * Downloads the bars loaded on each chart on screen as CSV, one file per chart.
 * Built in the browser from the bars already loaded — nothing is fetched.
 * Returns how many files were downloaded.
 */
export function downloadChartData(): number {
  const s = useStore.getState();
  const count = getLayout(s.layoutId).count;
  const seen = new Set<string>();
  let files = 0;

  for (const pane of s.chartPanes.slice(0, count)) {
    if (!pane.contract) continue;
    const key = barsCacheKey(pane.contract.id, pane.timeframe);
    if (seen.has(key)) continue;
    seen.add(key);
    const bars = getLiveBars(key);
    if (!bars || bars.length === 0) continue;

    const rows = ['time,open,high,low,close,volume'];
    for (const b of bars) rows.push(`${b.t},${b.o},${b.h},${b.l},${b.c},${b.v}`);
    const blob = new Blob([rows.join('\n')], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${pane.contract.name}_${pane.timeframe.label}.csv`.replace(/[^\w.-]+/g, '_');
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    files++;
  }
  return files;
}
