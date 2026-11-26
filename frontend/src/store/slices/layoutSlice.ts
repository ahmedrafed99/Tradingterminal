import type { Contract } from '../../services/marketDataService';
import type { Trade } from '../../services/tradeService';
import type { NewsEvent } from '../../types/news';
import type { DatePreset } from '../../utils/cmeSession';
import type { Timeframe } from './instrumentSlice';
import { DEFAULT_PINNED } from './instrumentSlice';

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

// ---------------------------------------------------------------------------
// Dual Chart
// ---------------------------------------------------------------------------
export interface DualChartState {
  dualChart: boolean;
  secondContract: Contract | null;
  secondTimeframe: Timeframe;
  selectedChart: 'left' | 'right';
  splitRatio: number;
  pendingDrillTarget: { chartId: 'left' | 'right'; time: number } | null;
  setDualChart: (enabled: boolean) => void;
  setSecondContract: (contract: Contract) => void;
  setSecondTimeframe: (tf: Timeframe) => void;
  setSelectedChart: (side: 'left' | 'right') => void;
  setSplitRatio: (ratio: number) => void;
  setPendingDrillTarget: (target: { chartId: 'left' | 'right'; time: number }) => void;
  clearPendingDrillTarget: () => void;
}

// ---------------------------------------------------------------------------
// Market Depth
// ---------------------------------------------------------------------------
export interface MarketDepthState {
  domEnabled: boolean;
  domColor: string;
  domHoverExpand: boolean;
  domRowLayout: 'count' | 'price';
  domRowSize: number;
  domBarPlacement: 'left' | 'right' | 'middle';
  domBarOffset: number;
  domBarLength: number;
  secondDomEnabled: boolean;
  secondDomColor: string;
  secondDomHoverExpand: boolean;
  secondDomRowLayout: 'count' | 'price';
  secondDomRowSize: number;
  secondDomBarPlacement: 'left' | 'right' | 'middle';
  secondDomBarOffset: number;
  secondDomBarLength: number;
  setDomEnabled: (enabled: boolean) => void;
  setDomColor: (color: string) => void;
  setDomHoverExpand: (enabled: boolean) => void;
  setDomRowLayout: (mode: 'count' | 'price') => void;
  setDomRowSize: (size: number) => void;
  setDomBarPlacement: (placement: 'left' | 'right' | 'middle') => void;
  setDomBarOffset: (offset: number) => void;
  setDomBarLength: (length: number) => void;
  setSecondDomEnabled: (enabled: boolean) => void;
  setSecondDomColor: (color: string) => void;
  setSecondDomHoverExpand: (enabled: boolean) => void;
  setSecondDomRowLayout: (mode: 'count' | 'price') => void;
  setSecondDomRowSize: (size: number) => void;
  setSecondDomBarPlacement: (placement: 'left' | 'right' | 'middle') => void;
  setSecondDomBarOffset: (offset: number) => void;
  setSecondDomBarLength: (length: number) => void;
}

// ---------------------------------------------------------------------------
// Bid/Ask Footprint
// ---------------------------------------------------------------------------
export interface BidAskFootprintState {
  bidAskEnabled: boolean;
  secondBidAskEnabled: boolean;
  setBidAskEnabled: (enabled: boolean) => void;
  setSecondBidAskEnabled: (enabled: boolean) => void;
}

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
}

// ---------------------------------------------------------------------------
// Popover Positions
// ---------------------------------------------------------------------------
export interface PopoverPositionsState {
  popoverPositions: Record<string, { x: number; y: number }>;
  setPopoverPosition: (key: string, pos: { x: number; y: number }) => void;
}

export type LayoutSlice = UiState & BottomPanelState & DualChartState & MarketDepthState & BidAskFootprintState & NewsState & OrderPanelPositionState & WatchlistPanelState & PopoverPositionsState;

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

  // Dual Chart
  dualChart: false,
  secondContract: null,
  secondTimeframe: DEFAULT_PINNED[0],
  selectedChart: 'left' as 'left' | 'right',
  splitRatio: 0.5,
  pendingDrillTarget: null,
  setDualChart: (dualChart) => set({ dualChart }),
  setSecondContract: (secondContract) => set({ secondContract }),
  setSecondTimeframe: (secondTimeframe) => set({ secondTimeframe }),
  setSelectedChart: (selectedChart) => set({ selectedChart }),
  setSplitRatio: (splitRatio) => set({ splitRatio: Math.max(0.2, Math.min(0.8, splitRatio)) }),
  setPendingDrillTarget: (pendingDrillTarget) => set({ pendingDrillTarget }),
  clearPendingDrillTarget: () => set({ pendingDrillTarget: null }),

  // Market Depth
  domEnabled: false,
  domColor: '#808080',
  domHoverExpand: true,
  domRowLayout: 'price' as 'count' | 'price',
  domRowSize: 1,
  domBarPlacement: 'left' as 'left' | 'right' | 'middle',
  domBarOffset: 0,
  domBarLength: 30,
  secondDomEnabled: false,
  secondDomColor: '#808080',
  secondDomHoverExpand: true,
  secondDomRowLayout: 'price' as 'count' | 'price',
  secondDomRowSize: 1,
  secondDomBarPlacement: 'left' as 'left' | 'right' | 'middle',
  secondDomBarOffset: 0,
  secondDomBarLength: 30,
  setDomEnabled: (domEnabled) => set({ domEnabled }),
  setDomColor: (domColor) => set({ domColor }),
  setDomHoverExpand: (domHoverExpand) => set({ domHoverExpand }),
  setDomRowLayout: (domRowLayout) => set({ domRowLayout }),
  setDomRowSize: (domRowSize) => set({ domRowSize }),
  setDomBarPlacement: (domBarPlacement) => set({ domBarPlacement }),
  setDomBarOffset: (domBarOffset) => set({ domBarOffset }),
  setDomBarLength: (domBarLength) => set({ domBarLength }),
  setSecondDomEnabled: (secondDomEnabled) => set({ secondDomEnabled }),
  setSecondDomColor: (secondDomColor) => set({ secondDomColor }),
  setSecondDomHoverExpand: (secondDomHoverExpand) => set({ secondDomHoverExpand }),
  setSecondDomRowLayout: (secondDomRowLayout) => set({ secondDomRowLayout }),
  setSecondDomRowSize: (secondDomRowSize) => set({ secondDomRowSize }),
  setSecondDomBarPlacement: (secondDomBarPlacement) => set({ secondDomBarPlacement }),
  setSecondDomBarOffset: (secondDomBarOffset) => set({ secondDomBarOffset }),
  setSecondDomBarLength: (secondDomBarLength) => set({ secondDomBarLength }),

  // Bid/Ask Footprint
  bidAskEnabled: false,
  secondBidAskEnabled: false,
  setBidAskEnabled: (bidAskEnabled) => set({ bidAskEnabled }),
  setSecondBidAskEnabled: (secondBidAskEnabled) => set({ secondBidAskEnabled }),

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
    set(watchlistOpen ? { watchlistOpen, alertsPanelOpen: false } : { watchlistOpen }),
  setWatchlistWidth: (width) =>
    set({ watchlistWidth: Math.round(Math.max(WATCHLIST_MIN_WIDTH, Math.min(WATCHLIST_MAX_WIDTH, width))) }),
  alertsPanelOpen: false,
  alertsListScope: 'symbol' as AlertsListScope,
  setAlertsPanelOpen: (alertsPanelOpen) =>
    set(alertsPanelOpen ? { alertsPanelOpen, watchlistOpen: false } : { alertsPanelOpen }),
  setAlertsListScope: (alertsListScope) => set({ alertsListScope }),

  // News
  newsEvents: [] as NewsEvent[],
  newsImpactFilter: { high: true, medium: false, low: false } as NewsImpactFilter,
  setNewsEvents: (newsEvents) => set({ newsEvents }),
  setNewsImpactFilter: (newsImpactFilter) => set({ newsImpactFilter }),

  // Popover Positions
  popoverPositions: {} as Record<string, { x: number; y: number }>,
  setPopoverPosition: (key, pos) => set((s) => ({ popoverPositions: { ...s.popoverPositions, [key]: pos } })),
});
