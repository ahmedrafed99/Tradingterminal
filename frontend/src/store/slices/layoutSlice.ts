import type { Trade } from '../../services/tradeService';
import type { NewsEvent } from '../../types/news';
import type { DatePreset } from '../../utils/cmeSession';

// ---------------------------------------------------------------------------
// UI
// ---------------------------------------------------------------------------
export interface UiState {
  settingsHydrated: boolean;
  settingsOpen: boolean;
  settingsInitialTab: string | null;
  setSettingsOpen: (open: boolean) => void;
  setSettingsInitialTab: (tab: string | null) => void;
  editingPresetId: string | 'new' | null;
  setEditingPresetId: (id: string | 'new' | null) => void;
  hideAccountName: boolean;
  hideBalance: boolean;
  hideRpnl: boolean;
  hideUpnl: boolean;
  /** When true, MLL pill shows distance-to-MLL (`balance - maximumLoss`) instead of the absolute floor. */
  mllShowDistance: boolean;
  pnlMode: '$' | 'points';
  setHideAccountName: (v: boolean) => void;
  setHideBalance: (v: boolean) => void;
  setHideRpnl: (v: boolean) => void;
  setHideUpnl: (v: boolean) => void;
  setMllShowDistance: (v: boolean) => void;
  setPnlMode: (v: '$' | 'points') => void;
  copyEnabled: boolean;
  copyMasterAccountId: string | null;
  copyFollowerIds: string[];
  setCopyEnabled: (v: boolean) => void;
  setCopyMasterAccountId: (id: string | null) => void;
  setCopyFollowerIds: (ids: string[]) => void;
}

// ---------------------------------------------------------------------------
// Bottom Panel
// ---------------------------------------------------------------------------
export interface BottomPanelState {
  bottomPanelOpen: boolean;
  bottomPanelRatio: number;
  bottomPanelTab: 'orders' | 'positions' | 'trades' | 'conditions' | 'stats' | 'strategies';
  tradesDatePreset: DatePreset;
  sessionTrades: Trade[];
  displayTrades: Trade[];
  visibleTradeIds: string[];
  presetCounts: Partial<Record<DatePreset, number>>;
  bottomPanelPreviousRatio: number;
  positionsAccountFilter: 'current' | 'all';
  positionsInstrumentFilter: 'current' | 'all';
  setPositionsAccountFilter: (v: 'current' | 'all') => void;
  setPositionsInstrumentFilter: (v: 'current' | 'all') => void;
  setBottomPanelPreviousRatio: (ratio: number) => void;
  setBottomPanelOpen: (open: boolean) => void;
  setBottomPanelRatio: (ratio: number) => void;
  setBottomPanelTab: (tab: 'orders' | 'positions' | 'trades' | 'conditions' | 'stats' | 'strategies') => void;
  toggleBottomPanel: () => void;
  setTradesDatePreset: (preset: DatePreset) => void;
  setSessionTrades: (trades: Trade[]) => void;
  setDisplayTrades: (trades: Trade[]) => void;
  toggleTradeVisibility: (tradeId: string) => void;
  toggleTradeVisibilityBulk: (tradeIds: string[]) => void;
  clearVisibleTradeIds: () => void;
  setPresetCounts: (counts: Partial<Record<DatePreset, number>>) => void;
}

// Per-chart state (instrument, timeframe, market depth, footprint) lives in chartPanesSlice.

// ---------------------------------------------------------------------------
// News
// ---------------------------------------------------------------------------
export interface NewsImpactFilter {
  high: boolean;
  medium: boolean;
  low: boolean;
}

export interface NewsState {
  newsEvents: NewsEvent[];
  newsImpactFilter: NewsImpactFilter;
  setNewsEvents: (events: NewsEvent[]) => void;
  setNewsImpactFilter: (filter: NewsImpactFilter) => void;
}

// ---------------------------------------------------------------------------
// Order Panel Position
// ---------------------------------------------------------------------------
export interface OrderPanelPositionState {
  orderPanelSide: 'left' | 'right';
  orderPanelOpen: boolean;
  setOrderPanelSide: (side: 'left' | 'right') => void;
  toggleOrderPanel: () => void;
}

// ---------------------------------------------------------------------------
// Watchlist side panel
// ---------------------------------------------------------------------------
export const WATCHLIST_MIN_WIDTH = 240;
export const WATCHLIST_MAX_WIDTH = 520;

export type WatchlistGroupBy = 'none' | 'exchange' | 'market';
export type WatchlistSymbolDisplay = 'symbol' | 'name';

export interface WatchlistSettings {
  groupBy: WatchlistGroupBy;
  columns: { last: boolean; change: boolean; changePct: boolean };
  showLogo: boolean;
  symbolDisplay: WatchlistSymbolDisplay;
}

export const WATCHLIST_SETTINGS_DEFAULTS: WatchlistSettings = {
  groupBy: 'none',
  columns: { last: true, change: true, changePct: true },
  showLogo: true,
  symbolDisplay: 'symbol',
};

/** Alerts list scope: only the selected chart's instrument, or every alert. */
export type AlertsListScope = 'symbol' | 'all';

/**
 * Right-edge side panels (watchlist, alerts). Only one is open at a time; both share
 * `watchlistWidth` so switching panels doesn't make the chart jump.
 */
export interface WatchlistPanelState {
  watchlistOpen: boolean;
  watchlistWidth: number;
  watchlistSettings: WatchlistSettings;
  alertsPanelOpen: boolean;
  alertsListScope: AlertsListScope;
  setWatchlistOpen: (open: boolean) => void;
  setWatchlistWidth: (width: number) => void;
  setWatchlistSettings: (patch: Partial<WatchlistSettings>) => void;
  setAlertsPanelOpen: (open: boolean) => void;
  setAlertsListScope: (scope: AlertsListScope) => void;
  analysesPanelOpen: boolean;
  analysesListScope: AlertsListScope;
  setAnalysesPanelOpen: (open: boolean) => void;
  setAnalysesListScope: (scope: AlertsListScope) => void;
}

// ---------------------------------------------------------------------------
// Popover Positions
// ---------------------------------------------------------------------------
export interface PopoverPositionsState {
  popoverPositions: Record<string, { x: number; y: number }>;
  setPopoverPosition: (key: string, pos: { x: number; y: number }) => void;
}

export type LayoutSlice = UiState & BottomPanelState & NewsState & OrderPanelPositionState & WatchlistPanelState & PopoverPositionsState;

type Set = {
  (partial: Partial<LayoutSlice>): void;
  (fn: (s: LayoutSlice) => Partial<LayoutSlice>): void;
};

export const createLayoutSlice = (set: Set): LayoutSlice => ({
  // UI
  settingsHydrated: false,
  settingsOpen: false,
  settingsInitialTab: null,
  setSettingsOpen: (settingsOpen) => set({ settingsOpen }),
  setSettingsInitialTab: (settingsInitialTab) => set({ settingsInitialTab }),
  editingPresetId: null,
  setEditingPresetId: (editingPresetId) => set({ editingPresetId }),
  hideAccountName: false,
  hideBalance: false,
  hideRpnl: false,
  hideUpnl: false,
  mllShowDistance: false,
  pnlMode: '$' as '$' | 'points',
  setHideAccountName: (hideAccountName) => set({ hideAccountName }),
  setHideBalance: (hideBalance) => set({ hideBalance }),
  setHideRpnl: (hideRpnl) => set({ hideRpnl }),
  setHideUpnl: (hideUpnl) => set({ hideUpnl }),
  setMllShowDistance: (mllShowDistance) => set({ mllShowDistance }),
  setPnlMode: (pnlMode) => set({ pnlMode }),
  copyEnabled: false,
  copyMasterAccountId: null as string | null,
  copyFollowerIds: [] as string[],
  setCopyEnabled: (copyEnabled) => set({ copyEnabled }),
  setCopyMasterAccountId: (copyMasterAccountId) => set({ copyMasterAccountId }),
  setCopyFollowerIds: (copyFollowerIds) => set({ copyFollowerIds }),

  // Bottom Panel
  bottomPanelOpen: false,
  bottomPanelRatio: 0,
  bottomPanelPreviousRatio: 0.3,
  bottomPanelTab: 'orders' as 'orders' | 'positions' | 'trades' | 'conditions' | 'stats' | 'strategies',
  tradesDatePreset: 'today' as DatePreset,
  sessionTrades: [] as Trade[],
  displayTrades: [] as Trade[],
  visibleTradeIds: [] as string[],
  presetCounts: {} as Partial<Record<DatePreset, number>>,
  positionsAccountFilter: 'current' as 'current' | 'all',
  positionsInstrumentFilter: 'current' as 'current' | 'all',
  setPositionsAccountFilter: (positionsAccountFilter) => set({ positionsAccountFilter }),
  setPositionsInstrumentFilter: (positionsInstrumentFilter) => set({ positionsInstrumentFilter }),
  setBottomPanelPreviousRatio: (bottomPanelPreviousRatio) => set({ bottomPanelPreviousRatio }),
  setBottomPanelOpen: (bottomPanelOpen) => set({ bottomPanelOpen }),
  setBottomPanelRatio: (ratio) => set({ bottomPanelRatio: Math.max(0, Math.min(0.6, ratio)) }),
  setBottomPanelTab: (bottomPanelTab) => set({ bottomPanelTab }),
  toggleBottomPanel: () =>
    set((s) => {
      if (s.bottomPanelRatio > 0.05) {
        // Collapse: save current ratio, then collapse
        return { bottomPanelPreviousRatio: s.bottomPanelRatio, bottomPanelRatio: 0, bottomPanelOpen: false };
      } else {
        // Expand: restore previous ratio
        const ratio = s.bottomPanelPreviousRatio >= 0.05 ? s.bottomPanelPreviousRatio : 0.3;
        return { bottomPanelRatio: ratio, bottomPanelOpen: true };
      }
    }),
  setTradesDatePreset: (tradesDatePreset) => set({ tradesDatePreset }),
  setSessionTrades: (sessionTrades) => set({ sessionTrades }),
  setDisplayTrades: (displayTrades) => set({ displayTrades }),
  toggleTradeVisibility: (tradeId) =>
    set((s) => ({
      visibleTradeIds: s.visibleTradeIds.includes(tradeId)
        ? s.visibleTradeIds.filter((id) => id !== tradeId)
        : [...s.visibleTradeIds, tradeId],
    })),
  toggleTradeVisibilityBulk: (tradeIds) =>
    set((s) => {
      const allVisible = tradeIds.every((id) => s.visibleTradeIds.includes(id));
      return {
        visibleTradeIds: allVisible
          ? s.visibleTradeIds.filter((id) => !tradeIds.includes(id))
          : [...s.visibleTradeIds, ...tradeIds.filter((id) => !s.visibleTradeIds.includes(id))],
      };
    }),
  clearVisibleTradeIds: () => set({ visibleTradeIds: [] }),
  setPresetCounts: (presetCounts) => set({ presetCounts }),

  // Order Panel Position
  orderPanelSide: 'left' as 'left' | 'right',
  orderPanelOpen: true,
  setOrderPanelSide: (orderPanelSide) => set({ orderPanelSide }),
  toggleOrderPanel: () => set((s) => ({ orderPanelOpen: !s.orderPanelOpen })),

  // Watchlist side panel
  watchlistOpen: true,
  watchlistWidth: 300,
  watchlistSettings: WATCHLIST_SETTINGS_DEFAULTS,
  setWatchlistSettings: (patch) =>
    set((s) => ({ watchlistSettings: { ...s.watchlistSettings, ...patch } })),
  setWatchlistOpen: (watchlistOpen) =>
    set(watchlistOpen ? { watchlistOpen, alertsPanelOpen: false, analysesPanelOpen: false } : { watchlistOpen }),
  setWatchlistWidth: (width) =>
    set({ watchlistWidth: Math.round(Math.max(WATCHLIST_MIN_WIDTH, Math.min(WATCHLIST_MAX_WIDTH, width))) }),
  alertsPanelOpen: false,
  alertsListScope: 'symbol' as AlertsListScope,
  setAlertsPanelOpen: (alertsPanelOpen) =>
    set(alertsPanelOpen ? { alertsPanelOpen, watchlistOpen: false, analysesPanelOpen: false } : { alertsPanelOpen }),
  setAlertsListScope: (alertsListScope) => set({ alertsListScope }),
  analysesPanelOpen: false,
  analysesListScope: 'symbol' as AlertsListScope,
  setAnalysesPanelOpen: (analysesPanelOpen) =>
    set(analysesPanelOpen ? { analysesPanelOpen, watchlistOpen: false, alertsPanelOpen: false } : { analysesPanelOpen }),
  setAnalysesListScope: (analysesListScope) => set({ analysesListScope }),

  // News
  newsEvents: [] as NewsEvent[],
  newsImpactFilter: { high: true, medium: false, low: false } as NewsImpactFilter,
  setNewsEvents: (newsEvents) => set({ newsEvents }),
  setNewsImpactFilter: (newsImpactFilter) => set({ newsImpactFilter }),

  // Popover Positions
  popoverPositions: {} as Record<string, { x: number; y: number }>,
  setPopoverPosition: (key, pos) => set((s) => ({ popoverPositions: { ...s.popoverPositions, [key]: pos } })),
});
