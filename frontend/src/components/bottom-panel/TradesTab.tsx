import { startTransition, useCallback, useDeferredValue, useEffect, useMemo, useRef } from 'react';
import { realtimeService } from '../../services/realtimeService';
import type { Trade } from '../../services/tradeService';
import { tradeService } from '../../services/tradeService';
import { useStore } from '../../store/useStore';
import { OrderSide } from '../../types/enums';
import { getDateRange, type DatePreset, DATE_PRESET_LABELS } from '../../utils/cmeSession';
import { buildEntryMap } from '../../utils/tradeMatching';
import { Button } from '../shared/Button';
import { CustomSelect } from '../shared/CustomSelect';
import { TradesTable, type TradeRowInput } from '../shared/TradesTable';
import { allTradesCache, filterByPreset } from '../../services/tradeCache';
import { useContracts } from '../../hooks/useContracts';
import { showTradeOnChart } from '../chart/tradeFocus';

export function TradesTab() {
  const connected = useStore((s) => s.connected);
  const activeAccountId = useStore((s) => s.activeAccountId);
  const visibleTradeIds = useStore((s) => s.visibleTradeIds);
  const toggleTradeVisibilityBulk = useStore((s) => s.toggleTradeVisibilityBulk);
  const clearVisibleTradeIds = useStore((s) => s.clearVisibleTradeIds);
  const tradesDatePreset = useStore((s) => s.tradesDatePreset);
  const presetCounts = useStore((s) => s.presetCounts);
  const setPresetCounts = useStore((s) => s.setPresetCounts);
  const bottomPanelTab = useStore((s) => s.bottomPanelTab);
  // Display trades in store so the chart can access them for trade zone markers
  const displayTradesRaw = useStore((s) => s.displayTrades);
  const displayTrades = useDeferredValue(displayTradesRaw);
  const setDisplayTrades = useStore((s) => s.setDisplayTrades);

  const setTradesDatePreset = useStore((s) => s.setTradesDatePreset);

  const showDate = tradesDatePreset !== 'today';

  const ALL_PRESETS: DatePreset[] = ['today', 'week', 'month', 'all'];

  const presetOptions = ALL_PRESETS.map((p) => ({
    value: p,
    label: presetCounts?.[p] != null ? `${DATE_PRESET_LABELS[p]} (${presetCounts[p]})` : DATE_PRESET_LABELS[p],
  }));

  // Derive display trades and preset counts from the all-trades cache
  const applyPreset = useCallback((allTrades: Trade[]) => {
    const countClosing = (trades: Trade[]) =>
      trades.filter((t) => t.profitAndLoss != null && !t.voided).length;

    const preset = useStore.getState().tradesDatePreset;
    const filtered = filterByPreset(allTrades, preset);
    startTransition(() => setDisplayTrades(filtered));

    const counts: Partial<Record<DatePreset, number>> = {};
    for (const p of ALL_PRESETS) {
      counts[p] = countClosing(filterByPreset(allTrades, p));
    }
    setPresetCounts(counts);
  }, []);

  // Fetch all trades once, filter client-side for the active preset
  useEffect(() => {
    if (!connected || activeAccountId == null) return;
    let cancelled = false;

    const cached = allTradesCache.get(activeAccountId);
    if (cached) {
      applyPreset(cached);
      return;
    }

    const { startTimestamp } = getDateRange('all');
    tradeService
      .searchTrades(activeAccountId, startTimestamp)
      .then((trades) => {
        if (cancelled) return;
        allTradesCache.set(activeAccountId, trades);
        applyPreset(trades);
      })
      .catch((err) => {
        console.error('[TradesTab] Trades fetch failed:', err instanceof Error ? err.message : err);
      });
    return () => { cancelled = true; };
  }, [connected, activeAccountId]);

  // Re-filter when preset changes (no API call)
  useEffect(() => {
    if (activeAccountId == null) return;
    const cached = allTradesCache.get(activeAccountId);
    if (cached) applyPreset(cached);
  }, [tradesDatePreset]);

  // Re-fetch all trades on SignalR trade events (debounced 500ms)
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (!connected) return;
    const handler = () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
      debounceRef.current = setTimeout(() => {
        const state = useStore.getState();
        if (state.activeAccountId == null) return;
        allTradesCache.delete(state.activeAccountId);
        const { startTimestamp } = getDateRange('all');
        tradeService
          .searchTrades(state.activeAccountId, startTimestamp)
          .then((trades) => {
            allTradesCache.set(state.activeAccountId!, trades);
            applyPreset(trades);
          })
          .catch((err) => {
            console.error('[TradesTab] Trade event re-fetch failed:', err instanceof Error ? err.message : err);
          });
      }, 500);
    };
    realtimeService.onTrade(handler);
    return () => {
      realtimeService.offTrade(handler);
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, [connected]);

  // When stats popover is open it covers the entire screen — skip expensive
  // row computation and rendering so only StatsPopover pays the cost.
  const statsOpen = bottomPanelTab === 'stats';

  // Build entry map and filter to closing trades
  const entryMap = useMemo(() => statsOpen ? new Map<string, Trade>() : buildEntryMap(displayTrades), [displayTrades, statsOpen]);
  const closingTrades = useMemo(
    () => statsOpen ? [] : [...displayTrades].filter((t) => t.profitAndLoss != null && !t.voided).reverse(),
    [displayTrades, statsOpen],
  );

  // Group closing trades by matched entry
  const tradeInputs = useMemo(() => {
    const byEntry = new Map<string, Trade[]>();
    const unmatched: Trade[] = [];

    for (const t of closingTrades) {
      const entry = entryMap.get(t.id);
      if (!entry) { unmatched.push(t); continue; }
      const key = entry.id;
      if (!byEntry.has(key)) byEntry.set(key, []);
      byEntry.get(key)!.push(t);
    }

    const result: TradeRowInput[] = [];

    for (const [entryId, exits] of byEntry) {
      exits.sort((a, b) => new Date(a.creationTimestamp).getTime() - new Date(b.creationTimestamp).getTime());
      const entry = entryMap.get(exits[0].id)!;
      result.push({ entryId, entry, exits, isLong: exits[0].side !== OrderSide.Buy });
    }

    for (const t of unmatched) {
      result.push({ entryId: `unmatched:${t.id}`, entry: null, exits: [t], isLong: t.side !== OrderSide.Buy });
    }

    return result;
  }, [closingTrades, entryMap]);

  // Every exit in the selected period that has an entry, i.e. can be drawn on the chart
  const drawableIds = useMemo(() => tradeInputs.flatMap((g) => g.entry ? g.exits.map((t) => t.id) : []), [tradeInputs]);
  const canShowMore = useMemo(() => {
    const visible = new Set(visibleTradeIds);
    return drawableIds.some((id) => !visible.has(id));
  }, [drawableIds, visibleTradeIds]);

  const contractOf = useContracts(closingTrades.map((t) => t.contractId));

  const handleTradeClick = (ids: string[]) => {
    const group = tradeInputs.find((g) => g.exits.some((t) => t.id === ids[0]));
    if (!group) return;
    const exits = group.exits.filter((t) => ids.includes(t.id));
    const contract = contractOf(exits[0].contractId);
    // Symbol details not found: the chart can't switch to it, so only mark
    if (!contract) { toggleTradeVisibilityBulk(ids); return; }
    const exitTime = exits[exits.length - 1].creationTimestamp;
    showTradeOnChart({ ids, contract, entryTime: group.entry?.creationTimestamp ?? exitTime, exitTime });
  };

  const emptyLabels: Record<string, string> = {
    today: 'No trades today',
    week: 'No trades this week',
    month: 'No trades this month',
    all: 'No trades found',
  };

  if (statsOpen) return null;

  const filterSelect = (
    <CustomSelect
      value={tradesDatePreset}
      onChange={(v) => setTradesDatePreset(v as DatePreset)}
      options={presetOptions}
      padding="4px 8px"
      fontSize={11}
      dropdownMinWidth={130}
    />
  );

  if (closingTrades.length === 0) {
    return (
      <div className="flex flex-col h-full" style={{ width: '100%' }}>
        <div className="flex items-center h-8 shrink-0 border-b border-(--color-border)">
          <div style={{ width: '70%' }} />
          <div className="ml-auto" style={{ paddingRight: 16 }}>
            {filterSelect}
          </div>
        </div>
        <div className="flex items-center justify-center flex-1 text-(--color-text-dim) text-xs">
          {emptyLabels[tradesDatePreset]}
        </div>
      </div>
    );
  }

  return (
    <TradesTable
      groups={tradeInputs}
      showDate={showDate}
      contentWidth="70%"
      onSingleClick={(id) => handleTradeClick([id])}
      onGroupClick={handleTradeClick}
      selectedIds={visibleTradeIds}
      headerExtra={
        <>
          {canShowMore && (
            <Button style={{ padding: '3px 8px', fontSize: 11 }} onClick={() => toggleTradeVisibilityBulk(drawableIds)}>
              Mark all on chart
            </Button>
          )}
          {visibleTradeIds.length > 0 && (
            <Button style={{ padding: '3px 8px', fontSize: 11 }} onClick={clearVisibleTradeIds}>
              Clear chart marks
            </Button>
          )}
          {filterSelect}
        </>
      }
    />
  );
}
