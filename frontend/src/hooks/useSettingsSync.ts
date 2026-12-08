import { useEffect, useRef } from 'react';
import { personalDrawings } from '../analyses/personalDrawings';
import { useStore } from '../store/useStore';
import { persistenceService } from '../services/persistenceService';
import { migrateLegacyChartSettings, normalizePanes } from '../store/slices/chartPanesSlice';
import { migrateWatchlists } from '../store/slices/watchlistsSlice';

/** Debounce timer for saving settings to backend */
let saveTimer: ReturnType<typeof setTimeout> | null = null;

/** Snapshot of last-saved state — skip save if nothing changed */
let lastSavedSnapshot: string | null = null;

/** Keys we persist to the backend file */
function getPersistedState() {
  const store = useStore.getState();
  return {
    baseUrl: store.baseUrl,
    activeAccountId: store.activeAccountId,
    pinnedTimeframes: store.pinnedTimeframes,
    pinnedInstruments: store.pinnedInstruments,
    watchlists: store.watchlists,
    activeWatchlistId: store.activeWatchlistId,
    recentWatchlistIds: store.recentWatchlistIds,
    orderPanelOpen: store.orderPanelOpen,
    watchlistOpen: store.watchlistOpen,
    watchlistWidth: store.watchlistWidth,
    watchlistSettings: store.watchlistSettings,
    alertsPanelOpen: store.alertsPanelOpen,
    alertsListScope: store.alertsListScope,
    orderSize: store.orderSize,
    quickSizes: store.quickSizes,
    bracketPresets: store.bracketPresets,
    activePresetId: store.activePresetId,
    drawings: personalDrawings(store),
    hiddenAuthors: store.hiddenAuthors,
    analysisInviteEmails: store.analysisInviteEmails,
    confirmAnalysisDelete: store.confirmAnalysisDelete,
    analyses: store.analyses,
    analysisFolders: store.analysisFolders,
    openFolderIds: store.openFolderIds,
    analysisOrder: store.analysisOrder,
    viewedFollowedId: store.viewedFollowedId,
    analysesPanelOpen: store.analysesPanelOpen,
    analysesListScope: store.analysesListScope,
    drawingToolbarCollapsed: store.drawingToolbarCollapsed,
    drawingDefaults: store.drawingDefaults,
    hlineTemplates: store.hlineTemplates,
    layoutId: store.layoutId,
    chartPanes: store.chartPanes,
    layoutSizes: store.layoutSizes,
    layoutSync: store.layoutSync,
    // Layout templates themselves are saved one by one (useLayoutTemplatesSync); only these preferences ride along
    activeLayoutTemplateId: store.activeLayoutTemplateId,
    defaultLayoutTemplateId: store.defaultLayoutTemplateId,
    layoutAutosave: store.layoutAutosave,
    bottomPanelOpen: store.bottomPanelOpen,
    bottomPanelRatio: store.bottomPanelRatio,
    bottomPanelTab: store.bottomPanelTab,
    orderContract: store.orderContract,
    rememberCredentials: store.rememberCredentials,
    hideBalance: store.hideBalance,
    hideRpnl: store.hideRpnl,
    hideUpnl: store.hideUpnl,
    pnlMode: store.pnlMode,
    sizeDisplay: store.sizeDisplay,
  };
}

/**
 * Hook that syncs persisted store state to the backend file system.
 * - On mount: loads settings from backend and merges into store
 * - On change: debounced save to backend (500ms)
 */
export function useSettingsSync() {
  const hydrated = useRef(false);
  const identityLoaded = useStore((s) => s.identityLoaded);
  const userId = useStore((s) => s.user?.id ?? null);

  // Load the signed-in user's settings from the backend. Guests keep browser storage only.
  useEffect(() => {
    if (!identityLoaded) return;
    hydrated.current = false;
    if (userId === null) {
      useStore.setState({ settingsHydrated: true });
      return;
    }
    persistenceService
      .loadSettings()
      .then((raw) => {
        // Files saved before multi-chart layouts hold contract / dualChart / second* keys
        const saved: Record<string, unknown> = migrateWatchlists(migrateLegacyChartSettings({ ...(raw ?? {}) }));
        if (Array.isArray(saved.chartPanes)) saved.chartPanes = normalizePanes(saved.chartPanes);
        if (typeof saved.selectedChart !== 'number') delete saved.selectedChart;
        if (saved && Object.keys(saved).length > 0) {
          // File has data — merge into store (file wins over localStorage).
          // Only apply keys whose values actually changed (by value, not reference)
          // to avoid re-triggering effects that depend on object identity.
          const current = useStore.getState() as unknown as Record<string, unknown>;
          const patch: Record<string, unknown> = {};
          for (const [k, savedValue] of Object.entries(saved)) {
            if (JSON.stringify(current[k]) !== JSON.stringify(savedValue)) {
              patch[k] = savedValue;
            }
          }
          // Settings hold personal drawings only — keep the shared analyses' drawings already loaded
          if (Array.isArray(patch.drawings)) {
            const st = useStore.getState();
            const personal = new Set(personalDrawings(st));
            patch.drawings = [...patch.drawings, ...st.drawings.filter((d) => !personal.has(d))];
          }
          if (Object.keys(patch).length > 0) {
            useStore.setState(patch);
          }
        } else {
          // File is empty (first run) — seed it with current store state
          // so localStorage data gets backed up immediately
          persistenceService.saveSettings(getPersistedState()).catch((err) => {
            console.warn('[useSettingsSync] Initial settings seed failed:', err instanceof Error ? err.message : err);
          });
        }
        useStore.setState({ settingsHydrated: true });
        // Snapshot what we just loaded so the save handler can skip no-op saves
        lastSavedSnapshot = JSON.stringify(getPersistedState());
        // Delay enabling saves so the hydration setState doesn't trigger an immediate save-back
        requestAnimationFrame(() => { hydrated.current = true; });
      })
      .catch((err) => {
        console.warn('[useSettingsSync] Load failed, falling back to localStorage:', err instanceof Error ? err.message : err);
        useStore.setState({ settingsHydrated: true });
        lastSavedSnapshot = JSON.stringify(getPersistedState());
        requestAnimationFrame(() => { hydrated.current = true; });
      });
  }, [identityLoaded, userId]);

  // Subscribe to store changes and debounce-save to backend
  useEffect(() => {
    const unsub = useStore.subscribe(() => {
      if (!hydrated.current) return;

      if (saveTimer) clearTimeout(saveTimer);
      saveTimer = setTimeout(() => {
        const data = getPersistedState();
        const snapshot = JSON.stringify(data);
        if (snapshot === lastSavedSnapshot) return; // nothing changed — skip
        lastSavedSnapshot = snapshot;
        persistenceService.saveSettings(data).catch((err) => {
          console.warn('[useSettingsSync] Save failed:', err instanceof Error ? err.message : err);
        });
      }, 500);
    });

    // Flush any pending save on page unload so the backend file is never stale
    function flushBeforeUnload() {
      if (!hydrated.current) return; // guests / not loaded yet: nothing to save to the account
      if (saveTimer) {
        clearTimeout(saveTimer);
        saveTimer = null;
      }
      const data = getPersistedState();
      const snapshot = JSON.stringify(data);
      if (snapshot !== lastSavedSnapshot) {
        lastSavedSnapshot = snapshot;
        // Use fetch with keepalive for reliable delivery during unload
        fetch('/settings', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(data),
          keepalive: true,
        }).catch((err) => {
          console.warn('[useSettingsSync] Unload flush failed:', err instanceof Error ? err.message : err);
        });
      }
    }
    window.addEventListener('beforeunload', flushBeforeUnload);

    return () => {
      unsub();
      window.removeEventListener('beforeunload', flushBeforeUnload);
      if (saveTimer) clearTimeout(saveTimer);
    };
  }, []);
}
