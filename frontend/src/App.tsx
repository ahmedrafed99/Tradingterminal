import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { TopBar } from './components/TopBar';
import { ToastContainer } from './components/Toast';

import { SettingsModal } from './components/SettingsModal';
const ConditionModal = lazy(() => import('./components/bottom-panel/ConditionModal').then(m => ({ default: m.ConditionModal })));
import { ChartArea, ChartToolbar } from './components/chart';
import { BottomPanel } from './components/bottom-panel/BottomPanel';
import { OrderPanel } from './components/order-panel';
import { authService } from './services/authService';
import { accountService } from './services/accountService';
import { credentialService, type CredentialProfile } from './services/credentialService';
import { connectSavedProfile } from './services/savedLogin';
import { BROKERS, brokerIdOf, getBroker } from './constants/brokers';
import { marketDataService } from './services/marketDataService';
import { realtimeService } from './services/realtimeService';
import { useStore } from './store/useStore';
import { selectActiveContract, selectPane } from './store/chartSelectors';
import type { Contract } from './services/marketDataService';
import { useSettingsSync } from './hooks/useSettingsSync';
import { useLayoutTemplatesSync } from './hooks/useLayoutTemplatesSync';
import { useSharedAnalysesSync } from './hooks/useSharedAnalysesSync';
import { SharedLayoutPrompt } from './components/layoutTemplates/SharedLayoutPrompt';
import { FollowWatchlistLink } from './components/watchlist/FollowWatchlistLink';
import { useRemoteDrawings } from './hooks/useRemoteDrawings';
import { getCmeSessionStart, getDateRange } from './utils/cmeSession';
import { allTradesCache } from './components/bottom-panel/TradesTab';
import { tradeService } from './services/tradeService';
import { VerticalSeparator } from './components/shared/VerticalSeparator';
import { ChevronLeft } from './components/icons/ChevronLeft';
import { ChevronRight } from './components/icons/ChevronRight';
import { IS_DEMO } from './adapters/demo/index';
import { isViewOnlyContract } from './utils/viewOnly';
import { AuthModal } from './components/auth/AuthModal';
import { WatchlistPanel } from './components/watchlist/WatchlistPanel';
import { AlertsPanel } from './components/alerts/AlertsPanel';
import { AnalysesPanel } from './components/analyses/AnalysesPanel';
import { RightRail } from './components/side-panel/RightRail';
import { useIdentitySession } from './hooks/useIdentitySession';import { useAlertsSync } from './hooks/useAlertsSync';
import { DEFAULT_VIEW_ONLY_CONTRACT_ID } from './constants/viewOnly';

/**
 * Puts an auto-picked default instrument on chart 0 and on every chart that has none.
 * `replacePlaceholder` also swaps charts still showing chart 0's previous (guest placeholder) instrument.
 */
function setDefaultChartContract(contract: Contract, replacePlaceholder: boolean) {
  const s = useStore.getState();
  const placeholderId = selectPane(s, 0).contract?.id;
  s.chartPanes.forEach((pane, i) => {
    const replace = i === 0 || !pane.contract || (replacePlaceholder && pane.contract.id === placeholderId);
    if (replace) useStore.getState().setChartContract(i, contract);
  });
}

export default function App() {
  const connected = useStore((s) => s.connected);
  const settingsHydrated = useStore((s) => s.settingsHydrated);
  // Saved-connection restore has been kicked off (so `connecting` below is trustworthy).
  const [startupDone, setStartupDone] = useState(false);
  const connecting = useStore((s) => s.connections.some((c) => c.status === 'connecting'));
  const settingsOpen = useStore((s) => s.settingsOpen);
  const conditionModalOpen = useStore((s) => s.conditionModalOpen);
  const bottomPanelRatio = useStore((s) => s.bottomPanelRatio);
  const setBottomPanelRatio = useStore((s) => s.setBottomPanelRatio);
  const toggleBottomPanel = useStore((s) => s.toggleBottomPanel);
  const orderPanelSide = useStore((s) => s.orderPanelSide);
  const orderPanelOpen = useStore((s) => s.orderPanelOpen);
  const toggleOrderPanel = useStore((s) => s.toggleOrderPanel);
  const splitContainerRef = useRef<HTMLDivElement>(null);
  // True while the chart is only the guest placeholder (not something the user chose).
  const autoDefaultContractRef = useRef(false);
  const [transitioning, setTransitioning] = useState(false);
  const [bottomPanelHovered, setBottomPanelHovered] = useState(false);

  const handleToggle = useCallback(() => {
    setTransitioning(true);
    toggleBottomPanel();
    setTimeout(() => setTransitioning(false), 200);
  }, [toggleBottomPanel]);

  // Sync settings to/from backend file storage
  useSettingsSync();

  // Saved layout templates: load, first-run template, default on startup, autosave
  useLayoutTemplatesSync();

  // Shared analyses: load, live drawing sync, invites
  useSharedAnalysesSync();

  // Poll backend for Claude-pushed drawings
  useRemoteDrawings();

  // Restore the signed-in app user; handle verify / reset links from emails
  useIdentitySession();

  // Live list of server-side price alerts (chart alert lines) + fired notifications
  useAlertsSync();

  // Broker connections belong to the signed-in user. Once we know who that is: restore the
  // connections already live on the server + auto-connect their saved profiles. Signed out → none.
  const identityLoaded = useStore((s) => s.identityLoaded);
  const userId = useStore((s) => s.user?.id ?? null);
  useEffect(() => {
    if (!IS_DEMO && !identityLoaded) return;
    const store = useStore.getState();

    if (!IS_DEMO && userId == null) {
      // Signed out (or a different user signed out): drop any broker state left in this tab
      if (store.connections.length > 0) {
        realtimeService.disconnect().catch(() => {});
        store.connections.forEach((c) => store.removeConnection(c.id));
        store.setAccounts([]);
      }
      setStartupDone(true);
      return;
    }

    const connectProfile = (p: CredentialProfile) => {
      store.addConnection({ id: p.id, exchange: p.exchange, userName: p.userName, label: p.label, baseUrl: p.baseUrl ?? 'https://api.topstepx.com', status: 'connecting' });
      connectSavedProfile(p)
        .then(async () => {
          store.updateConnection(p.id, { status: 'connected' });
          const accts = await accountService.searchAccounts().catch(() => []);
          store.setAccounts(accts);
        })
        .catch((err) => {
          store.updateConnection(p.id, { status: 'error', errorMessage: err instanceof Error ? err.message : 'Failed' });
        });
    };

    // 1. Restore any connections already live in the backend (e.g. after page refresh)
    authService.getStatus()
      .then(async (status) => {
        const restoredIds = new Set<string>();
        if (status.connected) {
          const accounts = await accountService.searchAccounts();
          store.setAccounts(accounts);
          for (const [id, s] of Object.entries(status.exchanges ?? {})) {
            store.addConnection({ id, exchange: s.exchange, userName: id, baseUrl: s.baseUrl ?? 'https://api.topstepx.com', status: 'connected' });
            restoredIds.add(id);
          }
        }
        // 2. Auto-connect saved profiles that aren't already active
        const profiles = await credentialService.loadAll();
        for (const p of profiles) {
          if (!restoredIds.has(p.id)) connectProfile(p);
        }
      })
      .catch((err) => {
        console.warn('[App] Status check failed:', err instanceof Error ? err.message : err);
      })
      .finally(() => setStartupDone(true));
  }, [identityLoaded, userId]);

  // Listen for backend-pushed events for this user (e.g. remote disconnect via Telegram)
  useEffect(() => {
    if (IS_DEMO || userId == null) return;
    let active = true;
    const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${protocol}//${location.host}/ws/events`);
    ws.onopen = () => { if (!active) ws.close(); };
    ws.onmessage = async (e) => {
      if (!active) return;
      try {
        const event = JSON.parse(e.data as string);
        if (event.type === 'disconnect') {
          await realtimeService.disconnect();
          const s = useStore.getState();
          s.connections.forEach((c) => s.removeConnection(c.id));
          s.setAccounts([]);
        }
      } catch { /* ignore malformed */ }
    };
    return () => {
      active = false;
      if (ws.readyState === WebSocket.OPEN) ws.close();
      // If still CONNECTING, onopen will close it once the handshake finishes
    };
  }, [userId]);

  // The broker whose default symbol fills an empty chart: the first listed one that's connected
  const primaryBrokerId = useStore((s) =>
    BROKERS.find((b) => s.connections.some((c) => c.status === 'connected' && brokerIdOf(c) === b.id))?.id,
  );

  // Auto-load that broker's default symbol into chart and order panel when connected (single search)
  useEffect(() => {
    const broker = getBroker(primaryBrokerId);
    if (!connected || !settingsHydrated || !broker) return;
    const { orderContract: oc } = useStore.getState();
    const c = selectPane(useStore.getState(), 0).contract;
    // The guest placeholder chart gives way to NQ once a broker connects; a chart the user picked never does.
    const replaceGuestDefault = autoDefaultContractRef.current && isViewOnlyContract(c);
    if (c && oc && !replaceGuestDefault) return; // both already set
    marketDataService
      .searchContracts(broker.defaultSymbol, false, { exchange: broker.id })
      .then((contracts) => {
        const active = contracts.find((ct) => ct.activeContract);
        if (!active) return;
        const state = useStore.getState();
        if (!selectPane(state, 0).contract || replaceGuestDefault) {
          autoDefaultContractRef.current = false;
          setDefaultChartContract(active, replaceGuestDefault);
        }
        if (!state.orderContract) state.setOrderContract(active);
      })
      .catch((err) => {
        console.error('[App] Auto-load default symbol failed:', err instanceof Error ? err.message : err);
      });
  }, [connected, settingsHydrated, primaryBrokerId]);

  // Guests (no Topstep connection) still get a chart: load the default view-only instrument.
  useEffect(() => {
    if (connected || !settingsHydrated || !startupDone || connecting) return;
    const current = selectPane(useStore.getState(), 0).contract;
    // A remembered futures chart can't load without the broker — swap in the placeholder.
    if (current && isViewOnlyContract(current)) return;
    marketDataService.getViewOnlyContract(DEFAULT_VIEW_ONLY_CONTRACT_ID).then((c) => {
      const state = useStore.getState();
      if (c && !state.connected) {
        autoDefaultContractRef.current = true;
        setDefaultChartContract(c, true);
      }
    });
  }, [connected, connecting, settingsHydrated, startupDone]);

  // Trading UI (order panel, orders/positions/trades) only exists for a connected broker
  // AND a tradable instrument. View-only charts get the full width.
  const activeChartContract = useStore(selectActiveContract);
  const tradingVisible = connected && !isViewOnlyContract(activeChartContract);

  // Derive session trades from allTradesCache (populated by TradesTab)
  const activeAccountId = useStore((s) => s.activeAccountId);
  const displayTradesRaw = useStore((s) => s.displayTrades);

  useEffect(() => {
    if (!connected || activeAccountId == null) return;
    const cached = allTradesCache.get(activeAccountId);
    if (!cached) return; // Wait for TradesTab to populate the cache
    const sessionStart = getCmeSessionStart();
    useStore.getState().setSessionTrades(cached.filter((t) => t.creationTimestamp >= sessionStart));
  }, [connected, activeAccountId, displayTradesRaw]);

  // Re-fetch session trades on SignalR trade events (debounced 500ms)
  const tradeDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (!connected) return;
    const handler = () => {
      if (tradeDebounceRef.current) clearTimeout(tradeDebounceRef.current);
      tradeDebounceRef.current = setTimeout(() => {
        const state = useStore.getState();
        if (state.activeAccountId == null) return;
        // Fetch directly — don't rely on TradesTab being mounted to refresh cache
        const { startTimestamp } = getDateRange('all');
        tradeService
          .searchTrades(state.activeAccountId, startTimestamp)
          .then((trades) => {
            allTradesCache.set(state.activeAccountId!, trades);
            const sessionStart = getCmeSessionStart();
            state.setSessionTrades(trades.filter((t) => t.creationTimestamp >= sessionStart));
          })
          .catch((err) => {
            console.error('[App] Trade re-fetch failed:', err instanceof Error ? err.message : err);
          });
      }, 500);
    };
    realtimeService.onTrade(handler);
    return () => {
      realtimeService.offTrade(handler);
      if (tradeDebounceRef.current) clearTimeout(tradeDebounceRef.current);
    };
  }, [connected]);

  return (
    <div className="flex flex-col h-screen bg-(--color-bg) text-(--color-text)">
      {/* Guests get a single bar (the chart toolbar, which carries settings + user icon).
          TopBar stays mounted while hidden so its account/metrics effects keep their lifecycle. */}
      <div className={connected ? 'contents' : 'hidden'}>
        <TopBar />
      </div>

      {/* Chart toolbar spans the full width; every side panel starts below it. */}
      <ChartToolbar />

      {/* Main content area */}
      <main className="flex-1 flex flex-row min-h-0">
        {/* Trading panels stay mounted while hidden: they own broker streams and the risk guard,
            which must keep running if the user glances at a view-only chart mid-position. */}
        {orderPanelSide === 'left' && (
          <div className={tradingVisible ? 'contents' : 'hidden'}>
            <OrderPanel side="left" collapsed={!orderPanelOpen} />
            <div className="group relative w-1 flex-shrink-0 bg-(--color-panel) transition-colors">
              <div className="absolute right-0 top-0 bottom-0 w-px bg-(--color-border) group-hover:bg-(--color-text-dim) transition-colors pointer-events-none" />
              <button
                className={`absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-10
                  flex items-center justify-center rounded-sm
                  bg-(--color-surface) text-(--color-text) border border-(--color-border)
                  hover:bg-(--color-hover-toolbar) hover:text-(--color-text)
                  transition-all cursor-pointer
                  ${!orderPanelOpen ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'}`}
                style={{ width: 16, height: 24 }}
                onClick={toggleOrderPanel}
              >
                {orderPanelOpen ? <ChevronLeft /> : <ChevronRight />}
              </button>
            </div>
          </div>
        )}
        <div className="flex-1 min-w-0 flex flex-col min-h-0 overflow-hidden">
          <div ref={splitContainerRef} className="flex-1 flex flex-col min-h-0">
            <div
              style={{
                flex: tradingVisible ? 1 - bottomPanelRatio : 1,
                transition: transitioning ? 'flex 200ms ease' : 'none',
              }}
              className="flex flex-col min-h-0 overflow-hidden"
            >
              <ChartArea />
            </div>
            <div className={tradingVisible ? 'contents' : 'hidden'}>
            <VerticalSeparator
              containerRef={splitContainerRef}
              collapsed={bottomPanelRatio <= 0.05}
              highlighted={bottomPanelHovered}
              onToggle={handleToggle}
              onDrag={(mouseRatio) => {
                const newRatio = 1 - mouseRatio;
                setBottomPanelRatio(newRatio);
                if (newRatio >= 0.05) {
                  useStore.getState().setBottomPanelPreviousRatio(newRatio);
                }
              }}
            />
            <div
              style={{
                flex: bottomPanelRatio,
                minHeight: 40,
                transition: transitioning ? 'flex 200ms ease, min-height 200ms ease' : 'none',
              }}
              className="overflow-hidden"
              onMouseEnter={() => setBottomPanelHovered(true)}
              onMouseLeave={() => setBottomPanelHovered(false)}
            >
              <BottomPanel />
            </div>
            </div>
          </div>
        </div>
        {orderPanelSide === 'right' && (
          <div className={tradingVisible ? 'contents' : 'hidden'}>
            <div className="group relative w-1 flex-shrink-0 bg-(--color-panel) transition-colors">
              <div className="absolute left-0 top-0 bottom-0 w-px bg-(--color-border) group-hover:bg-(--color-text-dim) transition-colors pointer-events-none" />
              <button
                className={`absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-10
                  flex items-center justify-center rounded-sm
                  bg-(--color-surface) text-(--color-text) border border-(--color-border)
                  hover:bg-(--color-hover-toolbar) hover:text-(--color-text)
                  transition-all cursor-pointer
                  ${!orderPanelOpen ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'}`}
                style={{ width: 16, height: 24 }}
                onClick={toggleOrderPanel}
              >
                {orderPanelOpen ? <ChevronRight /> : <ChevronLeft />}
              </button>
            </div>
            <OrderPanel side="right" collapsed={!orderPanelOpen} />
          </div>
        )}
        <WatchlistPanel />
        <AlertsPanel />
        <AnalysesPanel />
        <RightRail />
      </main>

      {settingsOpen && <SettingsModal />}
      <AuthModal />
      {conditionModalOpen && (
        <Suspense fallback={null}>
          <ConditionModal />
        </Suspense>
      )}
      <ToastContainer />
      <SharedLayoutPrompt />
      <FollowWatchlistLink />
    </div>
  );
}
