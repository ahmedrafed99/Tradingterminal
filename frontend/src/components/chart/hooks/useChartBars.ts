import { useEffect, useRef, useState } from 'react';
import type { Contract } from '../../../services/marketDataService';
import type { Timeframe } from '../../../store/useStore';
import { useStore } from '../../../store/useStore';
import { realtimeService } from '../../../services/realtimeService';
import { isViewOnlyContract } from '../../../utils/viewOnly';
import { useBrokerLink } from '../../../hooks/useBrokerLink';
import { blocksChart, type BrokerLink } from '../../../utils/brokerLink';
import type { ChartRefs, ChartId } from './types';
import type { BacktestConfig } from '../CandlestickChart';
import { useHistoricalBars } from './useHistoricalBars';
import { useRealtimeQuotes } from './useRealtimeQuotes';
import { useMarketDepth } from './useMarketDepth';
import { useChartInteraction } from './useChartInteraction';

export function useChartBars(
  refs: ChartRefs,
  chartId: ChartId,
  contract: Contract | null,
  timeframe: Timeframe,
  backtestConfig?: BacktestConfig,
): { loading: boolean; error: string | null; link: BrokerLink | null; retry: () => void } {
  // View-only instruments load from public exchange data and need no broker connection.
  const brokerConnected = useStore((s) => s.connected);
  // A broker instrument also needs its own broker, not just any connection.
  const link = useBrokerLink(backtestConfig ? null : contract);
  const connected = !!link?.broker.publicData
    || (brokerConnected && (!link || link.status === 'connected'))
    || isViewOnlyContract(contract);

  // Accumulated trade volume map for anchor-mode FRVP drawings (price → contracts traded).
  // Shared: written on historical load, updated per tick in realtime.
  const tradeAnchorMapRef = useRef(new Map<number, number>());

  // Tick bar live state: how many more ticks until the current bar closes.
  // Shared: initialised from partial bar on load, decremented per tick in realtime.
  const ticksRemainingRef = useRef<number>(0);

  // Bump to force a historical bar reload (market hub reconnect, or "Try again")
  const [reconnectCount, setReconnectCount] = useState(0);
  useEffect(() => {
    const handler = () => setReconnectCount((c) => c + 1);
    realtimeService.onMarketReconnect(handler);
    return () => { realtimeService.offMarketReconnect(handler); };
  }, []);

  const { loading, error } = useHistoricalBars(refs, chartId, contract, timeframe, backtestConfig, connected, reconnectCount, tradeAnchorMapRef, ticksRemainingRef);
  // Another instrument's candles must not sit behind the "disconnected" message.
  const brokerDown = blocksChart(link);
  useEffect(() => {
    if (!brokerDown) return;
    refs.series.current?.setData([]);
    refs.bars.current = [];
    refs.lastBar.current = null;
  }, [brokerDown, contract, timeframe, refs]);

  useRealtimeQuotes(refs, contract, timeframe, backtestConfig, connected, tradeAnchorMapRef, ticksRemainingRef);
  useMarketDepth(refs, contract, backtestConfig, connected, chartId);
  useChartInteraction(refs);

  return { loading, error, link, retry: () => setReconnectCount((c) => c + 1) };
}
