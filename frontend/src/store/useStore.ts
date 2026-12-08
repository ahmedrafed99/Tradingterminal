import { create } from 'zustand';
import { persist } from 'zustand/middleware';

// Slice creators
import { createConnectionSlice } from './slices/connectionSlice';
import { createInstrumentSlice } from './slices/instrumentSlice';
import { createTradingSlice } from './slices/tradingSlice';
import { createDrawingsSlice } from './slices/drawingsSlice';
import { createAnalysesSlice } from './slices/analysesSlice';
import { personalDrawings } from '../analyses/personalDrawings';
import type { AnalysesSlice } from './slices/analysesSlice';
import { createLayoutSlice } from './slices/layoutSlice';
import { createConditionsSlice } from './slices/conditionsSlice';
import { createToastSlice } from './slices/toastSlice';
import { createShellSlice } from './slices/shellSlice';
import type { ShellSlice } from './slices/shellSlice';
import { createChartSettingsSlice, CHART_SETTINGS_DEFAULTS } from './slices/chartSettingsSlice';
import { createShortcutsSlice } from './slices/shortcutsSlice';
import { createBlacklistSlice } from './slices/blacklistSlice';
import { createLockoutSlice } from './slices/lockoutSlice';
import { createTradingSwitchSlice } from './slices/tradingSwitchSlice';
import type { TradingSwitchSlice } from './slices/tradingSwitchSlice';
import { createBacktestSlice } from './slices/backtestSlice';
import { createLiveStrategySlice } from './slices/liveStrategySlice';
import { createRiskGuardSlice } from './slices/riskGuardSlice';
import { createIdentitySlice } from './slices/identitySlice';
import { createAlertsSlice } from './slices/alertsSlice';
import { createLayoutTemplatesSlice } from './slices/layoutTemplatesSlice';
import { createWatchlistsSlice, migrateWatchlists } from './slices/watchlistsSlice';
import { WATCHLIST_SETTINGS_DEFAULTS } from './slices/layoutSlice';
import { createChartPanesSlice, migrateLegacyChartSettings, normalizePanes, LAYOUT_SYNC_DEFAULTS } from './slices/chartPanesSlice';
import type { ChartPanesSlice } from './slices/chartPanesSlice';
import { getLayout } from '../constants/chartLayouts';

// Slice types
import type { ConnectionSlice } from './slices/connectionSlice';
import type { InstrumentSlice } from './slices/instrumentSlice';
import type { TradingSlice } from './slices/tradingSlice';
import type { DrawingsSlice } from './slices/drawingsSlice';
import type { LayoutSlice } from './slices/layoutSlice';
import type { ConditionsSlice } from './slices/conditionsSlice';
import type { ToastSlice } from './slices/toastSlice';
import type { ChartSettingsSlice } from './slices/chartSettingsSlice';
import type { ShortcutsSlice } from './slices/shortcutsSlice';
import type { BlacklistSlice } from './slices/blacklistSlice';
import type { LockoutSlice } from './slices/lockoutSlice';
import type { BacktestSlice } from './slices/backtestSlice';
import type { LiveStrategySlice } from './slices/liveStrategySlice';
import type { RiskGuardSlice } from './slices/riskGuardSlice';
import type { IdentitySlice } from './slices/identitySlice';
import type { AlertsSlice } from './slices/alertsSlice';
import type { LayoutTemplatesSlice } from './slices/layoutTemplatesSlice';
import type { WatchlistsSlice } from './slices/watchlistsSlice';

// Re-export commonly used types so consumers don't need to change imports
export type { Timeframe } from './slices/instrumentSlice';
export { DEFAULT_PINNED, MORE_TIMEFRAMES, TIMEFRAMES } from './slices/instrumentSlice';
export type { ToastItem } from './slices/toastSlice';

// ---------------------------------------------------------------------------
// Combined store
// ---------------------------------------------------------------------------

// AUTO-BUMPED by pre-commit hook when store slices change. Do not edit manually.
const STORE_VERSION = 52;

type Store = ConnectionSlice & InstrumentSlice & TradingSlice
  & DrawingsSlice & LayoutSlice & ChartPanesSlice & ConditionsSlice & ToastSlice & ChartSettingsSlice & ShortcutsSlice & BlacklistSlice & LockoutSlice & BacktestSlice & LiveStrategySlice & RiskGuardSlice & IdentitySlice & AlertsSlice & LayoutTemplatesSlice & AnalysesSlice & WatchlistsSlice & TradingSwitchSlice & ShellSlice;

export const useStore = create<Store>()(
  persist(
    (set, get) => ({
      ...createConnectionSlice(set as any),
      ...createInstrumentSlice(set as any),
      ...createWatchlistsSlice(set as any),
      ...createTradingSlice(set as any),
      ...createDrawingsSlice(set as any),
      ...createLayoutSlice(set as any),
      ...createChartPanesSlice(set as any),
      ...createConditionsSlice(set as any),
      ...createToastSlice(set as any),
      ...createChartSettingsSlice(set as any),
      ...createShortcutsSlice(set as any),
      ...createBlacklistSlice(set as any, get as any),
      ...createLockoutSlice(set as any, get as any),
      ...createTradingSwitchSlice(set as any),
      ...createBacktestSlice(set as any),
      ...createLiveStrategySlice(set as any),
      ...createRiskGuardSlice(set as any),
      ...createIdentitySlice(set as any),
      ...createAlertsSlice(set as any),
      ...createLayoutTemplatesSlice(set as any),
      ...createAnalysesSlice(set as any),
      ...createShellSlice(set as any),
    }),
    {
      name: 'chart-store',
      version: STORE_VERSION,
      migrate: (persisted: any, version: number) => {
        if (version > STORE_VERSION) return {}; // persisted state is newer than this code → reset
        if (version === 0) {
          const wasVisible = persisted.newsVisible ?? true;
          delete persisted.newsVisible;
          persisted.newsImpactFilter = wasVisible
            ? { high: true, medium: false, low: false }
            : { high: false, medium: false, low: false };
        }
        if (version < 2) {
          // migrate flat blacklistedSymbols array → { global, accounts }
          const old: string[] = persisted.blacklistedSymbols ?? [];
          delete persisted.blacklistedSymbols;
          persisted.blacklist = { global: old, accounts: {} };
        }
        // Single/dual chart settings → multi-chart layout (keyed on shape, not version)
        migrateLegacyChartSettings(persisted);
        return persisted;
      },
      // Shallow merge would replace chartSettings wholesale and drop keys added after it was saved
      // (migrateLegacyChartSettings also runs here: migrate() is skipped when the version didn't change)
      merge: (persisted: any, current) => ({
        ...current,
        ...migrateWatchlists(migrateLegacyChartSettings(persisted ?? {})),
        newTradesOff: current.newTradesOff, // always loads with trading disabled
        chartPanes: normalizePanes(persisted?.chartPanes ?? current.chartPanes),
        layoutId: getLayout(persisted?.layoutId ?? current.layoutId).id,
        selectedChart: typeof persisted?.selectedChart === 'number' ? persisted.selectedChart : 0,
        layoutSync: { ...LAYOUT_SYNC_DEFAULTS, ...(persisted?.layoutSync ?? {}) },
        chartSettings: { ...CHART_SETTINGS_DEFAULTS, ...(persisted?.chartSettings ?? {}) },
        watchlistSettings: {
          ...WATCHLIST_SETTINGS_DEFAULTS,
          ...(persisted?.watchlistSettings ?? {}),
          columns: { ...WATCHLIST_SETTINGS_DEFAULTS.columns, ...(persisted?.watchlistSettings?.columns ?? {}) },
        },
      }),
      // Only persist settings-like data, not live state
      partialize: (s) => ({
        baseUrl: s.baseUrl,
        activeAccountId: s.activeAccountId,
        linkAccountChart: s.linkAccountChart,
        lastAccountByBroker: s.lastAccountByBroker,
        knownAccounts: s.knownAccounts,
        lastContractByBroker: s.lastContractByBroker,
        pinnedTimeframes: s.pinnedTimeframes,
        pinnedInstruments: s.pinnedInstruments,
        watchlists: s.watchlists,
        activeWatchlistId: s.activeWatchlistId,
        recentWatchlistIds: s.recentWatchlistIds,
        orderPanelOpen: s.orderPanelOpen,
        watchlistOpen: s.watchlistOpen,
        watchlistWidth: s.watchlistWidth,
        watchlistSettings: s.watchlistSettings,
        alertsPanelOpen: s.alertsPanelOpen,
        alertsListScope: s.alertsListScope,
        analysesPanelOpen: s.analysesPanelOpen,
        analysesListScope: s.analysesListScope,
        analyses: s.analyses,
        analysisFolders: s.analysisFolders,
        openFolderIds: s.openFolderIds,
        analysisOrder: s.analysisOrder,
        viewedFollowedId: s.viewedFollowedId,
        orderSize: s.orderSize,
        sizeUnit: s.sizeUnit,
        orderAmount: s.orderAmount,
        quickSizes: s.quickSizes,
        bracketUnits: s.bracketUnits,
        bracketPresets: s.bracketPresets,
        activePresetId: s.activePresetId,
        drawings: personalDrawings(s),
        hiddenAuthors: s.hiddenAuthors,
        analysisInviteEmails: s.analysisInviteEmails,
        confirmAnalysisDelete: s.confirmAnalysisDelete,
        drawingToolbarCollapsed: s.drawingToolbarCollapsed,
        drawingDefaults: s.drawingDefaults,
        hlineTemplates: s.hlineTemplates,
        customColors: s.customColors,
        layoutId: s.layoutId,
        chartPanes: s.chartPanes,
        selectedChart: s.selectedChart,
        layoutSizes: s.layoutSizes,
        layoutSync: s.layoutSync,
        bottomPanelOpen: s.bottomPanelOpen,
        bottomPanelRatio: s.bottomPanelRatio,
        bottomPanelPreviousRatio: s.bottomPanelPreviousRatio,
        bottomPanelTab: s.bottomPanelTab,
        tradesDatePreset: s.tradesDatePreset,
        orderContract: s.orderContract,
        orderLinkedToChart: s.orderLinkedToChart,
        newsImpactFilter: s.newsImpactFilter,
        conditionServerUrl: s.conditionServerUrl,
        chartSettings: s.chartSettings,
        customShortcuts: s.customShortcuts,
        hideAccountName: s.hideAccountName,
        hideBalance: s.hideBalance,
        hideRpnl: s.hideRpnl,
        hideUpnl: s.hideUpnl,
        sizeDisplay: s.sizeDisplay,
        mllShowDistance: s.mllShowDistance,
        copyEnabled: s.copyEnabled,
        copyMasterAccountId: s.copyMasterAccountId,
        copyFollowerIds: s.copyFollowerIds,
        blacklist: s.blacklist,
        lockouts: s.lockouts,
        popoverPositions: s.popoverPositions,
        backtestOpen: s.backtestOpen,
        backtestExchange: s.backtestExchange,
        backtestSymbol: s.backtestSymbol,
        backtestFrom: s.backtestFrom,
        backtestTo: s.backtestTo,
        backtestTimeframe: s.backtestTimeframe,
        backtestStrategyName: s.backtestStrategyName,
        backtestStrategyCode: s.backtestStrategyCode,
        backtestStrategies: s.backtestStrategies,
        backtestBottomRatio: s.backtestBottomRatio,
        backtestBottomPreviousRatio: s.backtestBottomPreviousRatio,
        riskGuardEnabled: s.riskGuardEnabled,
        riskGuardMaxLoss: s.riskGuardMaxLoss,
        alertRepeat: s.alertRepeat,
        layoutTemplates: s.layoutTemplates,
        layoutTemplatesOwner: s.layoutTemplatesOwner,
        activeLayoutTemplateId: s.activeLayoutTemplateId,
        defaultLayoutTemplateId: s.defaultLayoutTemplateId,
        layoutAutosave: s.layoutAutosave,
        shellParts: s.shellParts,
        priceScaleWidths: s.priceScaleWidths,
      }),
    },
  ),
);
