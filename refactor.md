# Refactor Plan

## To Do: Proper Error Handling Across the App

Goal: no raw errors on screen. Every failure says in plain words what happened, names the right broker, and offers a way out. The broker-disconnected handling is the model: `components/shared/BrokerDownNotice.tsx`, `components/chart/ChartStatusOverlay.tsx`, `utils/brokerLink.ts`.

For every failure: what happened, why (if known), what to do next (retry, reconnect, switch broker, settings), raw text only under "Technical details". Never remove something because it is unavailable: grey it and say why.

- [x] Broker not connected: chart, symbol search, order panel, top bar
- [x] Chart history request fails: plain message with Try again
- [x] Connection that stops working mid-session (VPN switch, expired key) is shown as disconnected when its private stream or a user action says so (no timed checks)
- [x] Server restarted while the app is open: noticed at the next failed action, then signed in again
- [ ] Order, modify, cancel and close failures: plain reason instead of the broker's raw text
- [ ] Bottom panel (orders, positions, trades, stats): failed or unavailable is not shown as "empty"
- [ ] Watchlist, symbol search and view-only data failures: message with retry
- [ ] Settings, database, backtest, news and alerts screens: same treatment
- [ ] One shared way to turn server and broker errors into plain messages (started for connections: `utils/connectionError.ts`)

---

## To Do: Decoupling and Modularity

From a dependency scan and spot checks on 2026-12-08 (not a full code review). No big rewrite: the exchange modules, shared UI and server layering are in good shape.

- [ ] **1. Take live trading logic out of the order panel (do first).** `components/order-panel/OrderPanel.tsx` draws the panel and also processes live order, position and price updates, so a visual change can break trading. Move the order and position handling into their own modules. Run the TopstepX tests before and after. Details: item 1.4 in `docs/shared/refactor/README.md`.
- [ ] **2. Split the order lines code** (`components/chart/hooks/useOrderLines.ts`), when next working in it.
- [ ] **3. Split the bracket settings dialog** (`components/order-panel/BracketSettingsModal.tsx`), when next working in it.
- [ ] **4. Reduce direct use of the central store.** About 4 in 10 component files read it directly, so changing its shape has wide effects. Prefer shared selectors.
- [ ] **5. Reduce direct data-layer calls from screens.** About 1 in 3 component files import services directly, which makes them harder to test or reuse.
  - [x] Closing positions goes through `services/closeActions.ts`.
  - [ ] Placing and changing orders: same treatment.
- [ ] **6. Shrink other large files** as they are touched. 30 files are over 500 lines, many of them in chart drawing.
- [ ] **7. Remove the three circular dependencies:**
  - frontend: `utils/targets.ts` ↔ `types/bracket.ts`
  - backend: `services/tickAggregator.ts`, `barAggregator.ts`, `conditionEngine.ts`
  - backend: `adapters/hyperliquid/orders.ts`, `positions.ts`, `deferredTargets.ts`

---

## Shared UI Primitives

### Problem
New UI components (popovers, buttons) get added with no shared shell — each one invents its own padding, margin, border-radius, and hover handling from scratch. Result: visually inconsistent UI across 60+ components.

### Root cause
`shared/` has a `Modal` primitive but nothing for popovers or buttons. So every context menu, dropdown, and button re-implements the same shell and interactive styles differently.

### Missing primitives

#### 1. `shared/Popover.tsx`
The shell used by all floating overlays (context menus, color pickers, dropdowns).  
Standardizes: `bg-(--color-panel)`, `border-(--color-border)`, `SHADOW.XL`, `rounded-lg`, `py-1`.

#### 2. `shared/MenuItem.tsx`
A single row inside a popover/menu.  
Standardizes: `px-3 py-2`, `hover:bg-(--color-surface)`, `text-xs`, icon+label layout, `cursor-default`.

#### 3. `shared/Button.tsx`
Button with variants:
- `ghost` — transparent bg, optional border, `hover:bg-(--color-surface)`
- `primary` — filled `bg-(--color-accent)`, white text
- `danger` — filled `bg-(--color-error)`, white text
- `icon` — square, no label, `p-1.5`

Standardizes: padding (sm/md/lg), font-size `text-xs`, `rounded`, `transition-colors`, `disabled:opacity-50 disabled:cursor-not-allowed`.

### Components to migrate after primitives are built

| Component | Uses | Status |
|---|---|---|
| `ChartContextMenu` | Popover shell + MenuItem | ✅ MenuItem |
| `ChartTimeScaleContextMenu` | Popover shell + MenuItem | ✅ MenuItem |
| `ColorPopover` | Popover shell | ✅ CSS already matches |
| `InstrumentSelectorPopover` | Popover shell | ✅ hover fixed (CSS-only) |
| `LockoutButton` | Popover shell + Button (ghost, danger) | ✅ already done |
| `DatePresetSelector` | Popover shell + MenuItem | ⚠️ skipped — active state inverts bg/text, incompatible with MenuItem |
| `ChartToolbar` | Button (icon, ghost) | ⚠️ skipped — no icon variant; toolbar buttons are domain-specific |
| `DrawingEditToolbar` | Button (icon) | ⚠️ skipped — icon-only w-8 h-8 buttons don't map to Button variants |
| `BuySellButtons` | Button (primary) | ⚠️ skipped — buy/sell colors (--color-btn-buy/sell) are domain-specific |
| `ConditionModal` | Button (primary, ghost) | ✅ Button ghost for Cancel |
| `BracketSettingsModal` | Button (primary, ghost) | ✅ Button ghost for Reset/Delete/Discard |

---

## useChartBars Split

`useChartBars.ts` is 1183 lines across 7 concerns. Target: 4 focused hooks + a thin coordinator.

### Phase 1 — Bug fixes ✅
1. Added `if (cancelled) return;` after the partial-bar try/catch — prevents post-unmount state mutations and a subscription leak.
2. Rebuilt `dataMap` from `refs.bars.current` using `barToCandle()` instead of `candles` — partial bars now included in crosshair sync.

### Phase 2 — Pure moves ✅

| New file | Responsibility | Source lines |
|---|---|---|
| `useHistoricalBars.ts` | Backtest streaming + live load + cache + load-more + aggregation | 90–622 |
| `useRealtimeQuotes.ts` | Quotes + ticks + visibility backfill | 624–978 |
| `useMarketDepth.ts` | Depth subscription + DOM settings + hover | 980–1136 |
| `useChartInteraction.ts` | Dblclick chart-settings opener | 1138–1180 |
| `useChartBars.ts` | Thin coordinator | ~20 lines |

**Shared state** — coordinator owns, passes as args:
- `tradeAnchorMapRef` — written on load (historical), updated per tick (realtime)
- `ticksRemainingRef` — set on load (historical), decremented per tick (realtime)

Everything else owns cleanly: load-more refs + cache → `useHistoricalBars`; `domContractIdRef` → `useMarketDepth`; effect-local lets (`pendingBar`, `quoteRafId`, etc.) stay inside `useRealtimeQuotes`.

**Invariant:** hook call order in coordinator must match today's effect order — `useHistoricalBars` → `useRealtimeQuotes` → `useMarketDepth` → `useChartInteraction`. React fires effects in hook declaration order; reordering is an invisible behavior change.

**Do not split `useRealtimeQuotes` internally** — `handleQuote`, `flushQuote`, `triggerBackfill`, etc. share effect-local state. Splitting would force those into refs for no clarity gain.

### Phase 3 — Optional (separate PR)
- Consolidate the 6 DOM micro-effects in `useMarketDepth` into one.
- `useHistoricalBars` will still be ~530 lines — candidates for a further split: backtest vs live loading, load-more as `useLoadMore`.

### Verification (manual, after Phase 2)
1. Load chart → switch timeframe (aggregation fast-path + cache)
2. Switch contract (scroll reset, depth clear)
3. Watch live ticks update the forming bar
4. Switch to a tick-bar timeframe
5. Load backtest mode
6. Toggle market depth on/off
7. Simulate reconnect