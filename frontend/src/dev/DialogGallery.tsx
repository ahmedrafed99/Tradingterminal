import { useEffect, useLayoutEffect, useState } from 'react';
import { useStore } from '../store/useStore';
import { selectActiveContract } from '../store/chartSelectors';
import { InlineOverlayContext } from '../components/shared/InlineOverlay';
import { Toggle } from '../components/shared/Toggle';
// Dialogs
import { SettingsModal } from '../components/SettingsModal';
import { AuthModal } from '../components/auth/AuthModal';
import { AlertCreateModal } from '../components/alerts/AlertCreateModal';
import { ConditionModal } from '../components/bottom-panel/ConditionModal';
import { BracketSettingsModal } from '../components/order-panel/BracketSettingsModal';
import { SnapshotPreview } from '../components/chart/screenshot/SnapshotPreview';
import { OpenLayoutModal } from '../components/layoutTemplates/OpenLayoutModal';
import { UnsavedChangesModal } from '../components/layoutTemplates/UnsavedChangesModal';
import { ConfirmModal } from '../components/shared/ConfirmModal';
import { NameModal } from '../components/shared/NameModal';
import { ShareAnalysisModal } from '../components/analyses/ShareAnalysisModal';
import { ShareFolderModal } from '../components/analyses/ShareFolderModal';
import { MoveToFolderModal } from '../components/analyses/MoveToFolderModal';
import { ShareWatchlistModal } from '../components/watchlist/ShareWatchlistModal';
import type { WatchlistShare } from '../services/watchlistShareService';
import type { SharedAnalysis, SharedFolder } from '../analyses/analysisScope';
import { DatePickerModal } from '../components/shared/DatePickerModal';
import { GoToModal } from '../components/chart/GoToModal';
import { SymbolPickerModal } from '../components/shared/SymbolPickerModal';
import { OpenWatchlistModal } from '../components/watchlist/OpenWatchlistModal';
import { WatchlistImportModal } from '../components/watchlist/WatchlistImportModal';
// Popups
import { IndicatorsPopover } from '../components/chart/ChartToolbar';
import { ChartSettingsPopover } from '../components/chart/ChartSettingsPopover';
import { MarketDepthSettingsPopover } from '../components/chart/toolbar/MarketDepthSettingsPopover';
import { StudySettingsPopover } from '../components/chart/indicators/StudySettingsPopover';
import { RectSettingsPopover } from '../components/chart/toolbar/RectSettingsPopover';
import { FibSettingsPopover } from '../components/chart/toolbar/FibSettingsPopover';
import { FRVPSettingsPopover } from '../components/chart/toolbar/FRVPSettingsPopover';
import { TextPopover } from '../components/chart/toolbar/TextPopover';
import { PositionSettingsPopover } from '../components/chart/toolbar/PositionSettingsPopover';
import type { FibDrawing, FRVPDrawing, PositionDrawing, RectDrawing } from '../types/drawing';

/**
 * Dev-only page (`?dev=dialogs`): every dialog and popup rendered in place, side by side,
 * with sample data — no sign-in or broker connection needed. For spotting inconsistencies.
 */

// Dialogs focus their text box when they open (some after a delay), which would scroll this
// page to them. This module only loads on the dev gallery, so make focusing never scroll.
const nativeFocus = HTMLElement.prototype.focus;
HTMLElement.prototype.focus = function focusWithoutScroll(options?: FocusOptions) {
  nativeFocus.call(this, { ...options, preventScroll: true });
};

const noop = () => {};
const NOW = Math.floor(Date.now() / 1000);
const BASE = { color: '#2962ff', strokeWidth: 1, lineStyle: 'solid' as const, text: null, contractId: 'sample' };
const POINT_A = { time: NOW - 3600, price: 59000 };
const POINT_B = { time: NOW, price: 60000 };
const SAMPLE_RECT: RectDrawing = { ...BASE, id: 'rect', type: 'rect', p1: POINT_A, p2: POINT_B, fillColor: 'rgba(41,98,255,0.15)' };
const SAMPLE_FIB: FibDrawing = { ...BASE, id: 'fib', type: 'fib', p1: POINT_A, p2: POINT_B };
const SAMPLE_POSITION: PositionDrawing = { ...BASE, id: 'position', type: 'position', side: 'long', anchorTime: NOW - 3600, barOffset: 0, widthBars: 30, entryPrice: 59500, targetPrice: 60000, stopPrice: 59250 };
const SAMPLE_FRVP: FRVPDrawing = { ...BASE, id: 'frvp', type: 'frvp', anchorTime: NOW - 3600, pMin: 59000, pMax: 60000 };
const SAMPLE_TEXT: RectDrawing = { ...SAMPLE_RECT, id: 'text', text: { content: 'Sample note', color: '#d1d4dc', fontSize: 14, bold: false, italic: false, hAlign: 'center', vAlign: 'middle' } };
const SAMPLE_SYMBOLS = [
  { key: 'b1', name: 'BTCUSDT', exchange: 'BINANCE' },
  { key: 'b2', name: 'ETHUSDT', exchange: 'BINANCE' },
  { key: 'b3', name: 'SOLUSDT', exchange: 'BYBIT' },
];

function sampleCanvas(): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = 640; c.height = 360;
  const ctx = c.getContext('2d');
  if (ctx) { ctx.fillStyle = '#131722'; ctx.fillRect(0, 0, 640, 360); ctx.fillStyle = '#26a69a'; ctx.fillRect(80, 120, 480, 120); }
  return c;
}

function Card({ name, how, wide, children }: { name: string; how: string; wide?: boolean; children: React.ReactNode }) {
  return (
    <section className={`flex flex-col ${wide ? 'col-span-full' : ''}`} style={{ gap: 8 }}>
      <div>
        <div className="text-sm font-semibold text-(--color-text-bright)">{name}</div>
        <div className="text-xs text-(--color-text-muted)">{how}</div>
      </div>
      <div className="flex items-start" style={{ minHeight: 60 }}>{children}</div>
    </section>
  );
}

/** Opens the dialogs that are driven by store flags (they render nothing otherwise). */
function useOpenStoreDialogs() {
  useLayoutEffect(() => {
    const s = useStore.getState();
    s.setSettingsOpen(true);
    s.openAuthModal();
    s.openConditionModal();
    s.setEditingPresetId(s.bracketPresets[0]?.id ?? 'new');
  }, []);
}


const SAMPLE_SHARED_ANALYSIS: SharedAnalysis = {
  id: 'sample', instrumentKey: 'F:NQ', name: 'NQ – Team', createdAt: 0, updatedAt: 0,
  contract: { id: 'CON.F.US.NQ.Z26', name: 'NQZ26', description: 'Nasdaq 100', tickSize: 0.25, tickValue: 5, activeContract: true },
  ownerId: 1, editMode: 'all', myRole: 'owner',
  members: [
    { userId: 1, email: 'you@example.com', role: 'owner', addedAt: 0 },
    { userId: 2, email: 'sara@example.com', role: 'editor', addedAt: 0 },
    { userId: 3, email: 'john@example.com', role: 'viewer', addedAt: 0 },
  ],
  invites: [{ email: 'mike@example.com', role: 'editor' }],
};

const SAMPLE_SHARED_FOLDER: { name: string; shared: SharedFolder } = {
  name: 'Swing ideas',
  shared: {
    id: 'sample', name: 'Swing ideas', analysisIds: [],
    members: [{ userId: 2, email: 'sara@example.com', role: 'viewer', addedAt: 0 }],
    invites: [{ email: 'mike@example.com', role: 'editor' }],
  },
};

const SAMPLE_WATCHLIST_SHARE: { name: string; share: WatchlistShare } = {
  name: 'Swing setups',
  share: {
    id: 'sample', name: 'Swing setups', includeDrawings: true, linkToken: 'sample-link', updatedAt: 0,
    followers: [{ userId: 2, email: 'sara@example.com', addedAt: 0 }],
    invites: [{ email: 'mike@example.com' }],
  },
};

export function DialogGallery() {
  useOpenStoreDialogs();
  const contract = useStore(selectActiveContract);
  const [singleDate, setSingleDate] = useState('2026-11-20');
  const [range, setRange] = useState({ from: '2026-11-03', to: '2026-11-20' });
  const [columns, setColumns] = useState(() => {
    try { return sessionStorage.getItem('dialogGallery.cols') !== '1'; } catch { return true; }
  });

  // The app locks page scrolling (html/body overflow hidden); this page needs to scroll
  useLayoutEffect(() => {
    const els = [document.documentElement, document.body];
    const prev = els.map((el) => el.style.overflow);
    els.forEach((el) => { el.style.overflow = 'auto'; });
    return () => els.forEach((el, i) => { el.style.overflow = prev[i]; });
  }, []);

  // Refresh keeps the scroll position (restored once the layout has settled)
  useEffect(() => {
    history.scrollRestoration = 'manual';
    let y = 0;
    try { y = Number(sessionStorage.getItem('dialogGallery.scrollY') ?? 0); } catch { /* storage unavailable */ }
    let settled = false;
    const settle = setTimeout(() => {
      window.scrollTo(0, y);
      settled = true;
    }, 250);
    let t: ReturnType<typeof setTimeout> | null = null;
    const save = () => {
      if (!settled) return; // don't overwrite the saved position before it's restored
      try { sessionStorage.setItem('dialogGallery.scrollY', String(window.scrollY)); } catch { /* ignore */ }
    };
    const onScroll = () => { if (t) clearTimeout(t); t = setTimeout(save, 150); };
    window.addEventListener('scroll', onScroll);
    window.addEventListener('pagehide', save);
    return () => { clearTimeout(settle); window.removeEventListener('scroll', onScroll); window.removeEventListener('pagehide', save); };
  }, []);

  const setCols = (v: boolean) => {
    setColumns(v);
    try { sessionStorage.setItem('dialogGallery.cols', v ? '0' : '1'); } catch { /* ignore */ }
  };

  return (
    <InlineOverlayContext.Provider value={true}>
      <main className="min-h-screen bg-black text-(--color-text)" style={{ padding: '24px 24px 80px', fontSize: 13 }}>
        <header className="flex items-center flex-wrap" style={{ gap: 16, marginBottom: 24 }}>
          <div className="flex-1" style={{ minWidth: 260 }}>
            <h1 className="text-lg font-semibold text-(--color-text-bright)" style={{ margin: 0 }}>Dialog gallery (dev only)</h1>
            <div className="text-xs text-(--color-text-muted)">Every dialog and popup, rendered as the real components with sample data. Buttons work, but nothing here closes.</div>
          </div>
          <Toggle value={columns} onChange={setCols} label={<span className="text-xs">Side by side</span>} />
        </header>

        <h2 className="text-xs uppercase tracking-wider text-(--color-text-muted)" style={{ margin: '0 0 12px' }}>Dialogs</h2>
        <div className={columns ? 'grid' : 'flex flex-col'} style={{ gap: 32, gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 560px), 1fr))', alignItems: 'start' }}>
          <Card name="Settings" how="Gear icon (full screen in the app; boxed here)" wide>
            <div className="w-full overflow-hidden border border-(--color-border) rounded-lg [&>div]:w-full! [&>div]:h-[560px]!" style={{ height: 560 }}>
              <SettingsModal />
            </div>
          </Card>
          <Card name="Log in / sign up" how="User icon" wide><AuthModal /></Card>
          <Card name="Create alert" how="Right-click chart → alert">
            {contract
              ? <AlertCreateModal contract={contract} chartTimeframe="1m" initialPrice="60000" initialCondition="crosses_above" onClose={noop} />
              : <span className="text-xs text-(--color-text-muted)">Needs a symbol on the chart.</span>}
          </Card>
          <Card name="New condition" how="Bottom panel → Conditions → + New"><ConditionModal /></Card>
          <Card name="Bracket settings" how="Order panel → presets (needs a broker)"><BracketSettingsModal /></Card>
          <Card name="Screenshot preview" how="Camera icon"><SnapshotPreview captureChartCanvas={sampleCanvas} onClose={noop} /></Card>
          <Card name="Open layout" how='Layout menu or "." (signed-in only)'><OpenLayoutModal onOpen={noop} onRename={noop} onClose={noop} /></Card>
          <Card name="Unsaved changes" how="Switching layouts with autosave off"><UnsavedChangesModal name="My layout" onSave={noop} onDiscard={noop} onCancel={noop} /></Card>
          <Card name="Confirm" how="Clear / delete a list"><ConfirmModal title="Delete list" message={<>Delete <b>scalp</b> and its 3 symbols?</>} confirmLabel="Delete" danger onConfirm={noop} onClose={noop} /></Card>
          <Card name="Share analysis" how="Analyses panel → Share… (shared analysis owner)"><ShareAnalysisModal analysisId="sample" sample={SAMPLE_SHARED_ANALYSIS} onClose={noop} /></Card>
          <Card name="Share folder" how="Analyses panel → folder → Share"><ShareFolderModal folderId="sample" sample={SAMPLE_SHARED_FOLDER} onClose={noop} /></Card>
          <Card name="Share watchlist" how="Watchlist menu → Share…"><ShareWatchlistModal listId="sample" sample={SAMPLE_WATCHLIST_SHARE} onClose={noop} /></Card>
          <Card name="Move to folder" how="Analysis ⋯ → Move to folder…"><MoveToFolderModal count={1} current={null} onPick={noop} onNewFolder={noop} onClose={noop} /></Card>
          <Card name="Name prompt" how="New / rename / copy (watchlists, layouts)"><NameModal title="Create new list" confirmLabel="Create" placeholder="List name" initialName="Untitled list" onSubmit={noop} onClose={noop} /></Card>
          <Card name="Go to date" how="Right-click time axis → Go to"><GoToModal onClose={noop} onGoTo={noop} /></Card>
          <Card name="Date picker (single)" how="Shared calendar">
            <DatePickerModal mode="single" title="Pick a date" date={singleDate} onDateChange={setSingleDate} onConfirm={noop} onClose={noop} />
          </Card>
          <Card name="Date range" how="Strategy Lab → date range">
            <DatePickerModal mode="range" title="Date range" from={range.from} to={range.to} onChange={(from, to) => setRange({ from, to })} onClose={noop} />
          </Card>
          <Card name="Symbol search" how="Strategy Lab → symbol"><SymbolPickerModal items={SAMPLE_SYMBOLS} selectedKey="b1" onSelect={noop} onClose={noop} /></Card>
          <Card name="Watchlists" how="Shift+W / watchlist menu → Open list"><OpenWatchlistModal onRename={noop} onDelete={noop} onClose={noop} /></Card>
          <Card name="Import list" how="Watchlist menu → Import list"><WatchlistImportModal onClose={noop} /></Card>
        </div>

        <h2 className="text-xs uppercase tracking-wider text-(--color-text-muted)" style={{ margin: '48px 0 12px' }}>Popups</h2>
        <div className={columns ? 'grid' : 'flex flex-col'} style={{ gap: 32, gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 480px), 1fr))', alignItems: 'start' }}>
          <Card name="Indicators" how="Toolbar → Indicators"><IndicatorsPopover defaultOpen /></Card>
          <Card name="Chart settings" how="Gear at the chart's bottom right"><ChartSettingsPopover onClose={noop} /></Card>
          <Card name="Market depth settings" how="Indicators → Market Depth → edit"><MarketDepthSettingsPopover onClose={noop} /></Card>
          <Card name="Indicator settings" how="Indicator legend → settings (e.g. MACD)">
            <StudySettingsPopover
              chartIndex={0}
              uid="sample-macd"
              onClose={noop}
              preview={{ uid: 'sample-macd', type: 'macd', params: { fast: 12, slow: 26, signal: 9, source: 'close' }, colors: {} }}
            />
          </Card>
          <Card name="Rectangle settings" how="Select a rectangle → settings"><RectSettingsPopover drawing={SAMPLE_RECT} onUpdate={noop} onClose={noop} /></Card>
          <Card name="Position settings" how="Select a long / short position → settings"><PositionSettingsPopover position={SAMPLE_POSITION} drawingId="position" updateDrawing={noop} tickSize={0.25} onClose={noop} /></Card>
          <Card name="Fibonacci settings" how="Select a fib → settings"><FibSettingsPopover fib={SAMPLE_FIB} drawingId="fib" updateDrawing={noop} onClose={noop} /></Card>
          <Card name="Volume profile settings" how="Select an FRVP → settings"><FRVPSettingsPopover frvp={SAMPLE_FRVP} drawingId="frvp" updateDrawing={noop} autoTickSize={0.1} onClose={noop} /></Card>
          <Card name="Text" how="Select a drawing → text"><TextPopover drawing={SAMPLE_TEXT} onUpdate={noop} onClose={noop} /></Card>
        </div>

        <p className="text-xs text-(--color-text-muted)" style={{ marginTop: 40 }}>
          Not shown: Shared-layout prompt (needs a real share link) and Test signal (inside the Strategies tab). Menus and dropdowns are left out because they need their trigger button.
        </p>
      </main>
    </InlineOverlayContext.Provider>
  );
}
