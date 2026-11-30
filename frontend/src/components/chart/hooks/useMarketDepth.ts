import { useEffect, useRef } from 'react';
import type { Contract } from '../../../services/marketDataService';
import { useStore } from '../../../store/useStore';
import { DOM_DEFAULTS } from '../../../store/slices/chartPanesSlice';
import type { ChartId } from './types';

const BACKTEST_DOM = { ...DOM_DEFAULTS, color: '#2196f3', hoverExpand: false };
import { realtimeService, type DepthEntry } from '../../../services/realtimeService';
import { DepthType } from '../../../types/enums';
import type { ChartRefs } from './types';
import type { BacktestConfig } from '../CandlestickChart';

export function useMarketDepth(
  refs: ChartRefs,
  contract: Contract | null,
  backtestConfig: BacktestConfig | undefined,
  connected: boolean,
  chartId: ChartId,
): void {
  // Tracks which contract the depth primitive currently holds data for.
  // Used to distinguish a contract switch (must clear) from a reconnect (keep stale data).
  const domContractIdRef = useRef<string | null>(null);

  // The backtest chart has no market depth / footprint settings — it uses the defaults (off).
  const pane = useStore((s) => (chartId === 'backtest' ? null : s.chartPanes[chartId] ?? null));
  const dom = pane?.dom ?? BACKTEST_DOM;
  const domEnabled = dom.enabled;
  const domColor = dom.color;
  const domHoverExpand = dom.hoverExpand;
  const domRowLayout = dom.rowLayout;
  const domRowSize = dom.rowSize;
  const domBarPlacement = dom.barPlacement;
  const domBarOffset = dom.barOffset;
  const domBarLength = dom.barLength;
  const bidAskEnabled = pane?.bidAskEnabled ?? false;
  const volumeEnabled = pane?.volumeEnabled ?? false;

  // -- Market depth subscription (always active when connected+contract) --
  // Depth data feeds both the Market Depth indicator and FRVP drawings — decouple from domEnabled.
  useEffect(() => {
    if (backtestConfig) return;
    const vp = refs.domPrimitive.current;
    if (!vp || !connected || !contract) {
      // Don't clear — stale depth data persists while disconnected so bars
      // don't vanish during a backend restart. The Reset entry on reconnect
      // will wipe and refill the map with fresh data.
      return;
    }

    const contractId = contract.id;
    const tickSize = contract.tickSize;
    vp.setTickSize(tickSize);

    // Clear only when the contract actually changes, not on mere reconnects.
    // On first load or contract switch: restore persisted depth from localStorage
    // so bars appear immediately even before the gateway sends its first update.
    if (domContractIdRef.current !== contractId) {
      const storageKey = `dom-depth-${contractId}`;
      const saved = localStorage.getItem(storageKey);
      if (saved) {
        try {
          const entries: [number, number][] = JSON.parse(saved);
          vp.setVolumeMap(new Map(entries));
        } catch {
          vp.clear();
        }
      } else {
        vp.clear();
      }
      domContractIdRef.current = contractId;
    }

    function handleDepth(depthContractId: string, entries: DepthEntry[]) {
      if (depthContractId !== contractId || !vp) return;

      for (const entry of entries) {
        if (entry.type === DepthType.Reset) {
          vp.clear();
          continue;
        }
        if (entry.type === DepthType.VolumeAtPrice) {
          vp.updateLevel(entry.price, entry.volume);
        }
      }
    }

    // Save depth map to localStorage so it survives page refresh and backend restarts.
    function saveDepth() {
      if (!vp) return;
      const map = vp.getVolumeMap();
      if (map.size > 0) {
        localStorage.setItem(`dom-depth-${contractId}`, JSON.stringify([...map.entries()]));
      }
    }
    window.addEventListener('beforeunload', saveDepth);

    realtimeService.onDepth(handleDepth);
    realtimeService.subscribeDepth(contractId);

    return () => {
      realtimeService.offDepth(handleDepth);
      realtimeService.unsubscribeDepth(contractId);
      window.removeEventListener('beforeunload', saveDepth);
      // Save on disconnect too (backend restart case — no page unload fires).
      saveDepth();
    };
  }, [connected, contract]);

  // -- Market depth rendering toggle (separate from data so toggling doesn't re-subscribe) --
  useEffect(() => {
    refs.domPrimitive.current?.setEnabled(domEnabled);
  }, [domEnabled]);

  // -- Market depth color sync --
  useEffect(() => {
    refs.domPrimitive.current?.setColor(domColor);
  }, [domColor]);

  // -- Market depth hover expand sync --
  useEffect(() => {
    refs.domPrimitive.current?.setHoverExpand(domHoverExpand);
  }, [domHoverExpand]);

  // -- Market depth row layout sync --
  useEffect(() => {
    refs.domPrimitive.current?.setRowLayout(domRowLayout, domRowSize);
  }, [domRowLayout, domRowSize]);

  // -- Market depth bar placement sync --
  useEffect(() => {
    refs.domPrimitive.current?.setBarPlacement(domBarPlacement);
  }, [domBarPlacement]);

  // -- Market depth bar offset sync --
  useEffect(() => {
    refs.domPrimitive.current?.setBarOffset(domBarOffset);
  }, [domBarOffset]);

  // -- Market depth bar length sync --
  useEffect(() => {
    refs.domPrimitive.current?.setBarLength(domBarLength);
  }, [domBarLength]);

  // -- Bid/Ask footprint enabled sync --
  useEffect(() => {
    refs.bidAskPrimitive.current?.setEnabled(bidAskEnabled);
  }, [bidAskEnabled]);

  // -- Volume histogram enabled sync --
  useEffect(() => {
    refs.volumePrimitive.current?.setEnabled(volumeEnabled);
  }, [volumeEnabled]);

  // -- Market depth hover tracking (crosshair move feeds hover price to primitive) --
  useEffect(() => {
    const chart = refs.chart.current;
    const vp = refs.domPrimitive.current;
    if (!chart || !vp || !domEnabled) return;

    let rafId = 0;
    let lastMouseX = 0;

    function onCrosshairMove(param: import('lightweight-charts').MouseEventParams) {
      if (!vp) return;
      if (!param.point || !refs.series.current) {
        cancelAnimationFrame(rafId);
        rafId = 0;
        vp.setHoverPrice(null);
        return;
      }
      const x = param.point.x;
      const y = param.point.y;
      lastMouseX = x;
      if (!rafId) {
        rafId = requestAnimationFrame(() => {
          rafId = 0;
          const price = refs.series.current?.coordinateToPrice(y) ?? null;
          vp.setHoverPrice(price);
        });
      }
    }

    function onDblClick() {
      if (!vp || !refs.container.current) return;
      const chartWidth = refs.container.current.clientWidth;
      if (vp.isHoveringBar(lastMouseX, chartWidth)) {
        window.dispatchEvent(new CustomEvent('open-dom-settings'));
      }
    }

    const container = refs.container.current;
    chart.subscribeCrosshairMove(onCrosshairMove);
    container?.addEventListener('dblclick', onDblClick);
    return () => {
      cancelAnimationFrame(rafId);
      chart.unsubscribeCrosshairMove(onCrosshairMove);
      container?.removeEventListener('dblclick', onDblClick);
      vp.setHoverPrice(null);
    };
  }, [domEnabled]);
}
