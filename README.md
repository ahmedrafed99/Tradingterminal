# Trading Terminal

A localhost web app for trading on a candlestick chart. Built on an adapter pattern for multi-exchange support.

**Supported exchanges:**
- [ProjectX (TopstepX)](https://gateway.docs.projectx.com/docs/intro) — CME futures
- [cTrader Open API](https://help.ctrader.com/open-api/) — CFDs with any cTrader broker (see `docs/exchange-adapters/ctrader.md`)
- Hyperliquid — crypto perpetuals, live or testnet, with an API wallet key (see `docs/exchange-adapters/hyperliquid.md`)
- OKX — crypto perpetuals, live or demo, with an API key (see `docs/exchange-adapters/okx.md`)

---

## Documentation Guide

### Folder Map

All feature documentation lives in `docs/`, organized by scope.

```
docs/
├── shared/                    — Exchange-agnostic features
│   ├── api-layer/             — REST + WebSocket services, backend exchange adapter
│   ├── top-bar/               — Account selector, balance, UP&L, RP&L, latency
│   ├── backtest/              — Strategy Lab: tick data pipeline, SSE streaming, strategy runner
│   ├── candlestick-chart/     — Chart core: bars, toolbar, crosshair, primitive z-order
│   │   ├── ohlc-tooltip/      — OHLC hover tooltip
│   │   ├── bar-countdown/     — Current bar time remaining
│   │   ├── go-to-now/         — Floating scroll-to-latest button
│   │   ├── bar-replay/        — Replay past bars one by one from a chosen start bar
│   │   ├── symbol-display/    — Instrument label overlay
│   │   └── indicators/
│   │       ├── volume-profile/    — Session volume profile (GatewayDepth)
│   │       ├── studies/           — Technical indicators library (MA, RSI, MACD...)
│   │       └── bid-ask-footprint/ — Per-candle bid/ask footprint (GatewayQuote)
│   ├── chart-settings-menu/   — Gear button, quick popover, full settings modal
│   ├── design-tokens/         — Color palette rules + UI tokens
│   ├── chart-trading/         — + button, order lines, preview overlay, drag, labels
│   ├── chart-screenshot/      — Screenshot capture + clipboard
│   ├── chart-layout/          — Multi-chart layouts (1–16 charts) + sync
│   ├── layout-templates/      — Saved layout templates, share links, chart data download
│   ├── analyses/              — (Planned) Separate analyses per instrument, each shareable with roles + live editing
│   ├── drawing-tools/         — HLine, oval, arrow path, free draw, renderers, templates
│   │   └── undo/              — Ctrl+Z undo stack for drawings
│   ├── order-panel/           — Order entry panel (right side bar tab), market/limit, buy/sell, symbol blacklist
│   │   └── bracket-settings/  — Preset UI: SL, multi-TP, conditions
│   ├── bracket-engine/        — Runtime SL/TP placement after fill, condition evaluation
│   ├── bottom-panel/          — Orders, Positions, Trades tabs, trade zone visualization
│   ├── stats-dashboard/       — Stats popover: KPI cards, equity curve, PnL calendar
│   ├── chat-bot/              — AI chat panel with tool use
│   ├── conditional-orders/    — Candle-close triggered orders
│   ├── price-alerts/          — Server-side price alerts (cross / close conditions)
│   ├── database/              — Local SQLite for 1-min candles
│   ├── instrument-selector/   — Popover instrument picker with category/exchange filters
│   ├── journal/               — Trade journaling with screenshots
│   ├── news-display/          — Economic calendar + chart markers
│   ├── settings-persistence/  — File-based settings backup (survives cache clears)
│   ├── video-recording/       — Chart video recording for journaling
│   ├── system-monitor/        — Live data-flow monitor + session logs
│   ├── testing/               — Running tests, TopstepX protection rules
│   ├── voice-notifications/   — Audible voice clips on order/TP/SL fills
│   ├── openCandleInTimeframe/ — Right-click candle → jump to same time on lower timeframe
│   ├── frontend/              — Full index: all components, services, store slices, types
│   └── refactor/              — Known architectural issues and cleanup priorities
│
├── futures/                   — Futures-specific features (ProjectX/TopstepX)
│   ├── api-settings/          — ProjectX connection settings, API credentials
│   ├── bot-trading/           — Bot drawing tools: HLine, markers, SSE transport, API
│   ├── claude-trader/         — Autonomous NQ trading system (tools, journal, state)
│   ├── claude-strategies/     — Backtested algorithmic strategies (London Sniper, etc.)
│   ├── trading-strategy/      — Price action reversal research (Origin method)
│   └── account-copier/        — Copy trading: master → follower trade mirroring
│
├── crypto/                    — Crypto-specific features
│   └── hyperliquid/           — Hyperliquid auth, API reference, order types, testnet
│
└── exchange-adapters/         — Adapter architecture + per-exchange docs
    ├── README.md              — How the adapter pattern works, how to add exchanges
    ├── projectx.md            — ProjectX adapter specifics
    ├── ctrader.md             — cTrader adapter specifics + setup
    ├── hyperliquid.md         — Hyperliquid adapter specifics
    └── okx.md                 — OKX adapter specifics
```

### Quick Lookup

| I want to understand...                     | Go to |
|---------------------------------------------|-------|
| **Exchange & Adapter Architecture** | |
| How multi-exchange adapter pattern works    | `docs/exchange-adapters/` |
| ProjectX adapter specifics                  | `docs/exchange-adapters/projectx.md` |
| cTrader (Log in with cTrader, CFD symbols, setup) | `docs/exchange-adapters/ctrader.md` |
| Hyperliquid (connect, symbols, order sizes, stop / target, live updates, limits) | `docs/exchange-adapters/hyperliquid.md` |
| Hyperliquid API reference                   | `docs/crypto/hyperliquid/` |
| OKX (connect, demo, regions, why trading is disabled, order sizes, limits) | `docs/exchange-adapters/okx.md` |
| View-only exchanges (Binance, Bybit, OKX, Coinbase, Kraken, Hyperliquid — charts without login/trading) | `docs/shared/view-only-exchanges/` |
| Guest mode / hiding trading UI for view-only charts | `docs/shared/view-only-exchanges/` → How it behaves |
| Watchlist (right side panel with live prices; starred instruments; Watchlist tab in symbol picker) | `docs/shared/view-only-exchanges/` → Watchlist |
| Per-account saved settings / drawings / watchlist (database, guests vs signed-in) | `docs/shared/settings-persistence/` |
| User accounts: sign-up, sign-in, Google, email confirmation, password reset | `docs/shared/accounts/` |
| Enabling Google sign-in / real email / running accounts locally | `docs/shared/accounts/` → Running locally |
| Guest vs signed-in vs Pro: tiers, limits, sign-up popup timing, enforcement plan (design page, open `index.html`) | `docs/shared/access-tiers/index.html` |
| Public website (ChartingScope marketing site, `website/`) + "List your exchange" form (saved + emailed) | `docs/shared/website/` |
| Going live: hosting setup + pre-launch checklist | `docs/deployment-checklist.md` (what to build: `DEPLOYMENT_PLAN.md`) |
| ProjectX connection / API credentials       | `docs/futures/api-settings/` |
| **Backtesting** | |
| Strategy Lab overview + data pipeline       | `docs/shared/backtest/` |
| How tick-accurate fills work                | `docs/shared/backtest/` → Strategy Execution Engine |
| Strategy scripting API (bar, buy, setStop…) | `docs/shared/backtest/` → Strategy context |
| Adding a new symbol / exchange              | `docs/shared/backtest/` → Adding a new symbol |
| SSE bar streaming + chart rendering         | `docs/shared/backtest/` → Backend API |
| **Chart & Trading** | |
| The + button on the price scale             | `docs/shared/chart-trading/` → Plus Button |
| How order lines appear on the chart         | `docs/shared/chart-trading/` → Live Order & Position Lines |
| Preview ghost lines (SL/TP/Entry)           | `docs/shared/chart-trading/` → Preview Overlay |
| Drag-to-modify order prices                 | `docs/shared/chart-trading/` → Drag-to-Modify |
| Overlay labels (P&L, size, cancel)          | `docs/shared/chart-trading/` → Overlay Label System |
| Ad-hoc brackets (+SL/+TP, no preset)       | `docs/shared/chart-trading/` → Ad-Hoc Brackets |
| Position drag-to-create SL/TP              | `docs/shared/chart-trading/` → Position Drag-to-Create |
| How SL/TP are placed after entry fill       | `docs/shared/bracket-engine/` |
| Bracket preset configuration UI             | `docs/shared/order-panel/bracket-settings/` |
| Drawing renderers and hit testing           | `docs/shared/drawing-tools/` |
| Chart screenshot / clipboard                | `docs/shared/chart-screenshot/` |
| Multi-chart layouts (1–16 charts, picker, draggable dividers) | `docs/shared/chart-layout/` |
| Sync in layout: symbol / interval / crosshair / time | `docs/shared/chart-layout/` → UI |
| Adding a new layout to the picker           | `docs/shared/chart-layout/` → Layout catalog |
| Saved layouts (save / open / autosave / default / share link / download chart data) | `docs/shared/layout-templates/` |
| Analyses: separate analyses per instrument, sharing with Viewer/Editor/Owner, live co-editing (planned) | `docs/shared/analyses/` |
| Crosshair price label + primitive z-order   | `docs/shared/candlestick-chart/` → Price Scale Primitives |
| Chart settings gear + modal                 | `docs/shared/chart-settings-menu/` |
| Volume profile data source (GatewayDepth)   | `docs/shared/candlestick-chart/indicators/volume-profile/` |
| Bid/Ask footprint (per-candle bid/ask bars) | `docs/shared/candlestick-chart/indicators/bid-ask-footprint/` |
| Volume indicator (histogram under candles)  | `docs/shared/candlestick-chart/indicators/volume/` |
| Technical indicators (MA, EMA, Bollinger, RSI, MACD, Stochastic, ATR... 30 studies) | `docs/shared/candlestick-chart/indicators/studies/` |
| On-chart indicator legend (list under symbol, remove/settings) + adding an indicator | `docs/shared/candlestick-chart/indicators/volume/` → Indicator legend |
| Market-hours whitespace filtering (no chart gaps) | `docs/shared/candlestick-chart/` → Whitespace padding |
| Bar replay (Replay button, curtain line follows the mouse — click a start bar, play / step / speed) | `docs/shared/candlestick-chart/bar-replay/` |
| **Panels & UI** | |
| How realized P&L is calculated              | `docs/shared/top-bar/` → Centre — Realized P&L |
| How unrealized P&L is calculated            | `docs/shared/top-bar/` → Centre — Balance + UP&L |
| Orders, Positions and Trades tabs           | `docs/shared/bottom-panel/` |
| Positions tab (filters, flatten, click-to-focus chart) | `docs/shared/bottom-panel/` → Positions tab |
| Trade zone visualization (FIFO matching)    | `docs/shared/bottom-panel/` |
| Stats dashboard (KPI, equity curve, calendar)| `docs/shared/stats-dashboard/` |
| Instrument selector (categories, exchanges) | `docs/shared/instrument-selector/` |
| Symbol blacklist (block trading on symbols) | `docs/shared/order-panel/` → BlacklistBanner |
| Account lockout (block an account for a set time, every broker) | `docs/shared/api-layer/` → Lockout |
| Trading lock (disabled on load, hold to enable) | `docs/shared/order-panel/` → Trading lock |
| Hedge detection (prop firm cross-account guard) | `docs/shared/hedge-detection/` |
| Max loss per trade safeguard (auto-flatten)     | `docs/shared/risk-guard/` |
| Conditional orders (candle-close triggers)  | `docs/shared/conditional-orders/` |
| Price alerts (signed-in only; server-side, cross/close conditions, once or every time; per-account limit; toast / sound / desktop notification, Settings → Alerts; alerts side panel — + New form, this symbol or all, pause / resume, cancel; chart alert lines — drag to move, bin to cancel; right-click → Create alert) | `docs/shared/price-alerts/` |
| Voice notifications on fills                | `docs/shared/voice-notifications/` |
| Chart video recording                       | `docs/shared/video-recording/` |
| Live data-flow monitor + session logs       | `docs/shared/system-monitor/` |
| Market hours (open / closed per broker)     | `docs/shared/market-hours/` |
| News / economic calendar markers            | `docs/shared/news-display/` |
| Trade journal (screenshots, notes)          | `docs/shared/journal/` |
| AI chat panel                               | `docs/shared/chat-bot/` |
| **System & Architecture** | |
| Tests, TopstepX protection rules            | `docs/shared/testing/` |
| Design tokens (colors, font, z-index)       | `docs/shared/design-tokens/` |
| Settings persistence / file backup          | `docs/shared/settings-persistence/` |
| Local candles DB + Kaggle cloud sync        | `docs/shared/database/` |
| All Zustand store slices (10 domain slices) | `docs/shared/frontend/` → Zustand Store |
| All service API signatures                  | `docs/shared/frontend/` → Service Layer |
| Realtime adapter interface + hub events      | `docs/shared/frontend/` → realtimeService.ts / adapters/ |
| Shared components (Modal, TabButton, icons) | `docs/shared/frontend/` → Shared Components |
| Shared hooks (useClickOutside, etc.)        | `docs/shared/frontend/` → Shared Hooks |
| **Futures-Specific** | |
| Bot drawing tools (HLine, markers, API)     | `docs/futures/bot-trading/` |
| Copy trading / account copier               | `docs/futures/account-copier/` |
| Claude autonomous trader                    | `docs/futures/claude-trader/` |
| Algorithmic strategies (London Sniper, etc.)| `docs/futures/claude-strategies/` |
| Trading strategy research (Origin method)   | `docs/futures/trading-strategy/` |

---

## Architecture

```
┌─────────────────────────────────────────────────────────────────────┐
│                        Browser (localhost:5173)                      │
│                                                                      │
│  ┌──────────────────────────────────────────────────────────────┐   │
│  │                     React Application                        │   │
│  │                                                              │   │
│  │  ┌──────────────────────────────────────────────────────┐   │   │
│  │  │  Top Bar                                             │   │   │
│  │  │  • Account selector  • Balance / UP&L / RP&L         │   │   │
│  │  │  • Connection status • Latency      • Settings       │   │   │
│  │  └──────────────────────────────────────────────────────┘   │   │
│  │                                                              │   │
│  │  ┌─────────────────────────┐  ┌─────────────────────────┐   │   │
│  │  │   CandlestickChart      │  │       OrderPanel        │   │   │
│  │  │  ─────────────────────  │  │  ─────────────────────  │   │   │
│  │  │  • OHLCV rendering      │  │  • Market / Limit tabs  │   │   │
│  │  │  • Timeframe selector   │  │  • Buy / Sell buttons   │   │   │
│  │  │  • + button (quick      │  │  • Instrument selector  │   │   │
│  │  │    limit order)         │  │  • Contracts spinner    │   │   │
│  │  │  • Order price lines    │  │  • Bracket settings ⚙   │   │   │
│  │  │    (drag to modify)     │  │  • Preview checkbox     │   │   │
│  │  │  • ✕ cancel per order   │  │  • Position / P&L       │   │   │
│  │  │  • Preview ghost lines  │  └─────────────────────────┘   │   │
│  │  │  • Drawing tools        │                                 │   │
│  │  └─────────────────────────┘                                 │   │
│  │                                                              │   │
│  │  ┌──────────────────────────────────────────────────────┐   │   │
│  │  │  Bottom Panel                                        │   │   │
│  │  │  • Orders tab (open orders table)                    │   │   │
│  │  │  • Trades tab (session fills + trade zone overlay)   │   │   │
│  │  │  • Conditions tab (candle-close conditional orders)  │   │   │
│  │  └──────────────────────────────────────────────────────┘   │   │
│  │                                                              │   │
│  │  ┌──────────────────────────────────────────────────────┐   │   │
│  │  │  Zustand Store (10 domain slices)                    │   │   │
│  │  │  connection | instrument | trading | drawings        │   │   │
│  │  │  layout | conditions | chartSettings | shortcuts     │   │   │
│  │  │  blacklist | toast                                   │   │   │
│  │  └──────────────────────────────────────────────────────┘   │   │
│  │                                                              │   │
│  │  ┌──────────────────────────────────────────────────────┐   │   │
│  │  │  API Service Layer                                    │   │   │
│  │  │  authService · marketDataService · orderService      │   │   │
│  │  │  accountService · realtimeService (adapter facade)   │   │   │
│  │  │  pendingBracket (bracket plan for the server)        │   │   │
│  │  │  conditionService (remote condition server client)   │   │   │
│  │  └──────────────┬───────────────────────────────────────┘   │   │
│  └─────────────────┼───────────────────────────────────────────┘   │
└────────────────────┼────────────────────────────────────────────────┘
                     │ HTTP / WebSocket
┌────────────────────▼────────────────────────────────────────────────┐
│         Node.js / Express Proxy  (localhost:3001)                    │
│  • JWT held in memory — never exposed to browser                    │
│  • CORS locked to localhost:5173                                     │
│  • Zod validation on all routes                                      │
│  • Exchange adapter pattern: routes call getAdapter().domain.method()│
│  • ProjectX adapter: REST calls + SignalR WS proxy (JWT injected)   │
└────────────────────┬────────────────────────────────────────────────┘
                     │ HTTPS / WSS
┌────────────────────▼────────────────────────────────────────────────┐
│         ProjectX Gateway API  (api.topstepx.com)                       │
│                                                                      │
│  REST endpoints                   SignalR Hubs (rtc.topstepx.com)    │
│  ────────────────────────         ─────────────────────────         │
│  POST /api/Auth/loginKey          /hubs/market  → quotes            │
│  POST /api/History/retrieveBars   /hubs/user   → orders/positions   │
│  POST /api/Contract/search                                           │
│  POST /api/Contract/available                                        │
│  POST /api/Order/place                                               │
│  POST /api/Order/cancel                                              │
│  POST /api/Order/modify                                              │
│  POST /api/Order/searchOpen                                          │
│  POST /api/Account/search                                            │
│  POST /api/Trade/search                                              │
└──────────────────────────────────────────────────────────────────────┘
```

---

## Tech Stack

| Layer | Library |
|-------|---------|
| Frontend | React 19 + TypeScript + Vite |
| Chart | Lightweight Charts v5 (TradingView OSS) |
| State | Zustand (10 domain slices, persisted to localStorage + backend JSON file) |
| Styling | Tailwind CSS |
| Typography | System font stack: `-apple-system, BlinkMacSystemFont, Trebuchet MS, Roboto, Ubuntu, sans-serif` |
| Backend proxy | Node.js + Express |
| Real-time | @microsoft/signalr (isolated in ProjectX adapter) |

---

## Design Tokens

See [`docs/shared/design-tokens/`](docs/shared/design-tokens/) — colors, font, z-index, shadows, radii, transitions.

---

## Bracket Strategy

The app uses a **dual-path** bracket strategy depending on the number of take-profit levels. **SL is always attached as a native bracket** on the entry order for zero-latency protection.

- **0-1 TPs**: Uses **gateway-native brackets** — SL and TP are attached atomically to the entry order (zero latency gap). Requires "Auto OCO Brackets" enabled on the account. Gateway handles OCO auto-cancel.
- **2+ TPs** (or profit-based rules): **SL is still native**; the **server's bracket engine** places the TPs after the fill, resizes and moves the stop and runs the rules, with or without the app open.

See `docs/shared/bracket-engine/README.md` for the full runtime lifecycle.

---

## Quick Start

```bash
npm install          # installs root workspace deps
npm run dev          # starts both Vite (port 5173) and Express (port 3001)
```

Open `http://localhost:5173`, click the settings icon, enter your API key, and connect.
