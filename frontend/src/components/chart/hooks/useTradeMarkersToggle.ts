import { useStore } from '../../../store/useStore';
import { allTradesCache, filterByPreset, loadAccountTrades } from '../../../services/tradeCache';
import { chartTradeMarkers } from '../../../utils/tradeMarkers';
import { DATE_PRESET_LABELS } from '../../../utils/cmeSession';
import { showToast } from '../../../utils/toast';

export const TRADE_MARKERS_LABEL = 'Trade markers';

async function showMarkers(accountId: string, contractId: string) {
  try {
    const all = await loadAccountTrades(accountId);
    const store = useStore.getState();
    if (store.activeAccountId !== accountId) return;
    const period = filterByPreset(all, store.tradesDatePreset);
    // The chart draws from the store, which the Trades tab may not have filled yet
    store.setDisplayTrades(period);
    const { drawableIds } = chartTradeMarkers(period, all, store.visibleTradeIds, contractId);
    if (drawableIds.length === 0) {
      showToast('info', 'No trade markers', `No trades on this symbol (${DATE_PRESET_LABELS[store.tradesDatePreset]}).`);
      return;
    }
    store.toggleTradeVisibilityBulk(drawableIds);
  } catch (err) {
    showToast('error', 'Could not load trades', err instanceof Error ? err.message : String(err));
  }
}

/**
 * State of the "Trade markers" tick in the chart menus. Covers the chart's instrument
 * over the period selected in the Trades tab. Use it inside the open menu only:
 * it walks the trade history on every render.
 */
export function useTradeMarkersToggle(contractId: string) {
  const accountId = useStore((s) => s.activeAccountId);
  const preset = useStore((s) => s.tradesDatePreset);
  const visibleTradeIds = useStore((s) => s.visibleTradeIds);
  const sessionTrades = useStore((s) => s.sessionTrades);
  const displayTrades = useStore((s) => s.displayTrades);

  const cached = accountId == null ? undefined : allTradesCache.get(accountId);
  const known = [...sessionTrades, ...displayTrades, ...(cached ?? [])];
  const { shownIds, drawableIds } = chartTradeMarkers(
    filterByPreset(cached ?? [], preset), known, visibleTradeIds, contractId,
  );
  const checked = shownIds.length > 0;

  return {
    checked,
    // Only known to be empty once the history has been loaded
    disabled: accountId == null || (!checked && cached != null && drawableIds.length === 0),
    toggle: () => {
      // Every ID passed is visible, so the bulk toggle removes them
      if (checked) useStore.getState().toggleTradeVisibilityBulk(shownIds);
      else if (accountId != null) void showMarkers(accountId, contractId);
    },
  };
}
