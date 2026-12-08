# View-Only Exchanges

Charts for public exchange data — **no login, no broker connection, no trading**.
Works for guests; the Topstep connection only unlocks trading on Topstep futures.

Exchanges: Binance (spot + perpetuals), Bybit (spot + perpetuals), OKX (spot + perpetuals),
Coinbase (spot), Kraken (spot), Hyperliquid (perpetuals).

## How it behaves

| Situation | What the user sees |
|-----------|--------------------|
| Not connected | Full-width chart on a default instrument. The top bar is hidden — the chart toolbar is the only bar and carries a user-icon placeholder + settings button on its right. No order panel, no bottom panel. |
| Connected, chart on a Topstep futures symbol | Normal trading UI. |
| Connected, chart on a view-only symbol | Chart only (trading panels hidden, **not unmounted** — risk guard and broker streams keep running). Chart header shows the exchange name next to the instrument. |
| Connected for the first time while the guest placeholder is showing | Placeholder is replaced by NQ. A chart the user picked is never replaced. |

Hidden for view-only instruments: quick order, order/position lines, SL/TP drag, condition lines, risk guard line, price-limit lines, order panel, orders/positions/trades tabs.
Still available: indicators, drawings, dual chart, news markers, timeframes, chart settings.
Not available yet: order-book depth (Market Depth / footprint show nothing), backtesting on these symbols, pinning instruments.

## Instrument ids

`pub:<exchange>:<market>:<symbol>` — e.g. `pub:binance:perpetual:BTCUSDT`, `pub:kraken:spot:BTC/USD`.
The `pub:` prefix is the single switch everything routes on (`frontend/src/utils/viewOnly.ts`).
Display names: perpetuals get a `.P` suffix (`BTCUSDT.P`).

## Backend — `backend/src/publicMarket/`

| File | Role |
|------|------|
| `types.ts` | `PublicProvider` interface, `PublicContract` |
| `providers/<exchange>.ts` | One per exchange: symbol list + candle page fetch |
| `registry.ts` | Provider list — add an exchange by adding one line |
| `candleEngine.ts` | Any timeframe from the exchange's native ones (picks the coarsest native interval that divides the request and aggregates), parallel time windows, retry/backoff on rate limits |
| `symbolService.ts` | Symbol cache (10 min), search + ranking, id parse/build |
| `routes/publicMarketRoutes.ts` | Mounted at `/public` **without** `withConnection` |

Endpoints: `GET /public/exchanges`, `GET /public/symbols?q&exchange&market&limit`, `GET /public/contract?id=`, `POST /public/bars` (same body as `/market/bars`).

`POST /public/bars` and `POST /market/bars` (broker) go through the shared history cache `backend/src/services/barCache.ts` (see "Server history cache" in `docs/shared/candlestick-chart/README.md`).

**Why history goes through the server:** Binance (spot and perpetuals) sends no CORS header, so browsers refuse to read its REST history from another site (tested 2026-11-28). Bybit, OKX, Coinbase, Kraken and Hyperliquid allow it, so they could be fetched from the browser directly; they still use the server today. Live trades use websockets, which have no such restriction.
The Vite dev proxy needs `/public` (already in `frontend/vite.config.ts`).

### Per-exchange limits

| Exchange | Notes |
|----------|-------|
| Binance | Spot uses `data-api.binance.vision`. 1s candles spot only. |
| Bybit | 1000 per page. Rate limited — engine backs off and retries. |
| OKX | 100 per page, max 30 pages (~3000 bars initial). Day/week/month use the UTC variants. |
| Coinbase | Spot only; native 1m/5m/15m/1h/6h/1d. |
| Kraken | Only the latest 720 candles exist — older history can't be loaded. Symbols are `BTC/USD` (WebSocket form); REST alt names are mapped inside the provider. |
| Hyperliquid | Perpetuals only (main universe). Tick size derived from size decimals. |

Tick/second charts are not available for any view-only exchange (the server answers 422 with a readable message). Weeks/months only where the exchange has them natively.
Minimum tick size is clamped to `0.000001` (`providers/http.ts`) because the chart formats precision from `tickSize.toString()`, which breaks for exponent notation. Very low-priced coins (SHIB-style) therefore show 6 decimals at most.

## Frontend — live prices

Each chart opens the exchange's **public websocket directly from the browser** (no backend relay).

| File | Role |
|------|------|
| `adapters/public/feedSpecs.ts` | Trade-stream protocol per exchange (URL, subscribe message, batch subscribe, message-rate limit, parser, heartbeat) |
| `adapters/public/WsFeed.ts` | One reconnecting socket per (exchange, market), ref-counted subscriptions, resubscribe on reconnect. Subscriptions made in the same tick go out as batched messages, and all sends are paced to the exchange's per-second limit (Binance spot silently stops serving a socket that sends >5 msgs/s — a large watchlist used to kill it). |
| `adapters/public/publicRealtimeAdapter.ts` | `RealtimeAdapter` that turns trades into quotes + market ticks (no account/order streams) |
| `adapters/compositeAdapter.ts` | Routes by contract id to the broker adapter or the public adapter; fans handlers out to both |
| `services/realtimeService.ts` | Registers the composite adapter |
| `services/marketDataService.ts` | `retrieveBars` goes to `/public/bars` for `pub:` ids; `searchViewOnlyContracts`, `getViewOnlyContract`, `listViewOnlyExchanges` |

After a socket reconnect the chart reloads history (market-reconnect event) so no candles are missing.
A socket we closed ourselves (the last unsubscribe on a feed) never counts as a drop. If a quick re-subscribe opens a new socket before the old one finishes closing, the old one's events are ignored, so switching charts or layouts doesn't trigger a reconnect and a full history reload on every chart.
Bid/ask follow the last trade (a trade stream has no book), so the bid/ask footprint is meaningless here.

## UI wiring

- `App.tsx` — `tradingVisible = connected && !isViewOnlyContract(active chart contract)` controls the order panel, separators and bottom panel (`contents`/`hidden` wrappers, never unmounted). Guest default chart: `constants/viewOnly.ts`.
- `CandlestickChart.tsx` — passes `null` contract to all trading hooks for view-only instruments and shows the "View only" chip.
- `useChartBars.ts` / `useRealtimeQuotes.ts` — treat a view-only contract as "connected"; skip the broker connect step.
- `InstrumentSearchModal.tsx` + `utils/symbolSearch.ts` — the first row is instrument types (Watchlist, Futures, CFD, Perpetuals, Spot), the second the exchanges of the picked type, on one line: those that don't fit are in a **More** dropdown (`shared/OverflowChips.tsx`), which shows the picked exchange's name when it is one of them. Perpetuals / Spot list public instruments; Hyperliquid and OKX under Perpetuals list their tradable symbols once logged in (once a testnet / demo is connected, the exchange's chip gets an arrow to pick Live or Demo / Testnet). Futures asks to connect Topstep when disconnected.
- `TopBar.tsx` — wrapped in a `hidden` div in `App.tsx` while not connected (stays mounted). `ChartToolbar.tsx` shows `UserIcon` (placeholder, no action yet) + `SettingsIcon` at its right end while not connected.
- Logos in the picker (`constants/viewOnly.ts`, `shared/SymbolLogo.tsx`): coin logos from `assets.coincap.io` by base asset (multiplier / `k` prefixes stripped, so `1000PEPE` → pepe); exchange logos are the exchange's favicon via Google's favicon service (domain map `EXCHANGE_DOMAINS`). Both are third-party CDNs — a failed load falls back to a letter avatar.
- `OrderPanel.tsx` — never mirrors a view-only contract into the order contract.

## Adding an exchange

1. `backend/src/publicMarket/providers/<id>.ts` implementing `PublicProvider`.
2. Add it to `registry.ts`.
3. Add its trade-stream entry to `frontend/src/adapters/public/feedSpecs.ts` **and** to the server copy `backend/src/publicMarket/streams/feedSpecs.ts` (used by price alerts; the backend is built on its own, so it can't import frontend code).
4. Check candles and a live trade with a quick script before shipping.

## Watchlist

### Side panel (TradingView-style)

A collapsible **Watchlist** panel on the right edge of the app (`components/watchlist/WatchlistPanel.tsx`).
- Columns: Symbol, Last, Chg, Chg%. Last is live from the exchange websocket (seeded from the latest 1D close until the first trade, so quiet symbols aren't blank); Chg is vs. the **previous daily close** (fetched from 1D bars, refreshed every 5 min).
- `+` opens the same Symbol search dialog as the chart (`InstrumentSearchModal.tsx`, Watchlist tab hidden) — click a result to add it; the dialog stays open for adding more, rows already in the list are highlighted, the star removes. Hover a row → a bin covers the last column (hiding its value) and removes the symbol. Click a row → opens it on the selected chart.
- Sits below the chart toolbar (the toolbar spans the full width; `App.tsx` renders it above all side panels). A static right-edge rail (`side-panel/RightRail.tsx`, always visible) holds the bookmark-star icon (`icons/WatchlistIcon.tsx`) and the alerts button; click it (or the panel's chevron) to show/hide the panel, which opens to the rail's left. Only one side panel (watchlist or alerts) is open at a time. Drag the left edge to resize (240–520px, shared with the alerts panel via `side-panel/SidePanelShell.tsx`).
- **Settings menu (`…` in the header, `WatchlistSettingsMenu.tsx`):** Group by (No group / Exchange / Market: Spot or Perpetual — shown as section headings), Customize columns (Last, Change, Change %), Symbol display (Logo on/off; Symbol or Name). Stored as `watchlistSettings` (defaults in `layoutSlice.ts`). Uses the shared `RadioOption` control.
- **Multiple lists** (`store/slices/watchlistsSlice.ts`: `watchlists` + `activeWatchlistId`, always at least one list). The header title is the active list's name and opens the list menu (`WatchlistListMenu.tsx`): Make a copy, Rename, Clear list, Delete list (not the last one), Create new list, Import list, a **Recently used** section (up to 4 lists: the active one checked first, then most recently opened from `recentWatchlistIds`, topped up in saved order; click to switch; shown when there are 2+ lists), then Open list — labelled "Show all lists (N)…" when there are more than 4 (Shift+W, rebindable as `watchlist.open`; works with the panel closed). **Open list** (`OpenWatchlistModal.tsx`) shows every list with its symbol count: search, click to switch, hover to rename / delete. Dialogs are routed by `WatchlistDialogs.tsx` and use the shared `NameModal` / `ConfirmModal`. Saved data from before multiple lists (a single `watchlist` array) is converted by `migrateWatchlists` on load (browser storage and account settings).
- **Import list** (list menu, `WatchlistImportModal.tsx`): paste a public share link (`tradingview.com/watchlists/<id>/`) or upload the `.txt` from TradingView's "Export list". Backend `POST /public/watchlist-import` (`publicMarket/watchlistImport.ts`) reads the symbol array embedded in the share page (the URL is rebuilt from the numeric id, so only tradingview.com is fetched) or parses the text, drops `###Section` markers, and matches each `EXCHANGE:TICKER` (`.P` = perpetual) by base+quote. Unsupported exchanges (KuCoin, MEXC…) fall back to the same pair on the first supported exchange that lists it, and the result screen lists those swaps. Forex, indices and delisted pairs are skipped and listed. The import becomes a new list, named after the TradingView list (share link) or the file name (upload), and becomes active. TradingView sections are not kept yet.
- Not in the menu yet (TradingView has them): Table view toggle, custom sections, Volume / Extended hours columns, grouping by currency/sector.
- Open/closed state and width (`watchlistOpen`, `watchlistWidth`) are saved with the settings.
- Live prices: `hooks/useWatchlistQuotes.ts`. Quote subscriptions in `PublicRealtimeAdapter` are ref-counted, so the panel and the chart can watch the same symbol without cancelling each other.
- Not built yet (TradingView has them): share list / copy link, alert on a list, sections, flagged colour lists, hotlists, drag-to-reorder, exchange logo per row, flagging, futures symbols in the panel.

### Picker tab / stars

The symbol picker also has a **Watchlist** tab, and a star on each Perpetuals/Spot row. Both edit the **active** list. Stored in `watchlists` (full contracts) in the store and saved with the account's settings. Broker futures keep their separate pin stars.

## Not built yet

- Guest limits / sign-up nudges (needs the account system from `DEPLOYMENT_PLAN.md`; keep limits configurable).
- Order-book depth, backtesting on view-only symbols, pinned view-only instruments.
- More exchanges (Kraken Futures, Coinbase International, KuCoin, Bitget, stocks/forex data).
