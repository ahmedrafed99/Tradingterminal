import { useEffect, useRef } from 'react';
import { useStore } from '../../../store/useStore';
import type { ChartRefs } from './types';

/**
 * Holds the price scale at the width it had for this instrument while its candles load,
 * so the plot does not shift when the prices appear.
 */
export function usePriceScaleMemory(refs: Pick<ChartRefs, 'chart' | 'series'>, contractId: string | undefined, loading: boolean): void {
  const wasLoading = useRef(false);

  useEffect(() => {
    if (!contractId) return;
    const width = useStore.getState().priceScaleWidths[contractId];
    refs.chart.current?.priceScale('right').applyOptions({ minimumWidth: width ?? 0 });
  }, [refs.chart, contractId]);

  useEffect(() => {
    if (loading) {
      wasLoading.current = true;
      return;
    }
    if (!wasLoading.current || !contractId) return;
    wasLoading.current = false;
    // Release the hold, then measure the width the candles really need
    refs.chart.current?.priceScale('right').applyOptions({ minimumWidth: 0 });
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => {
        const width = refs.chart.current?.priceScale('right').width();
        if (width && refs.series.current?.data().length) useStore.getState().rememberPriceScaleWidth(contractId, width);
      });
    });
    return () => cancelAnimationFrame(frame);
  }, [refs.chart, refs.series, contractId, loading]);
}
