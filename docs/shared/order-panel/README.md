# Feature: Order Panel

Sidebar panel for manually entering orders.
Controls instrument selection, order type, size, bracket configuration,
and the preview toggle that overlays ghost lines on the chart.

- **Position**: A tab of the right side bar. The Order icon at the top of the right rail opens and closes it (shown only when the selected chart can be traded); the header chevron collapses it. It shares one slot and the draggable width with Watchlist, Alerts and Analyses, so only one is open at a time. It stays mounted while closed, so broker streams and the risk guard keep running. Open state persists as `orderPanelOpen` in `layoutSlice`. Buy / Sell stick to the bottom edge when the panel is too short to show them in place.
- **Container**: `side-panel/SidePanelShell`, header `Order · <symbol>`
- All section titles use `SECTION_LABEL` constant from `constants/styles.ts` (`text-[10px] uppercase tracking-wider text-[#787b86]`), centred (`text-center`), with `marginTop: 6` gap between label and content
- All input fields use `bg-[#111] border-[#2a2e39]`, focus: `border-[#1a3a6e]`
- All interactive buttons use `cursor-pointer` (with `disabled:cursor-not-allowed` override)

---

## Trading lock

Trading is **disabled every time the app loads**, so no trade is placed by accident.

- The order entry part of the panel is greyed out with one **Enable trading** button. Click and hold it for 1 second.
- The chart's **+** button (quick order) is hidden.
- Also refused: orders from preview lines and the bot API, arming a new condition, resuming a paused one, and starting a strategy.
- **Not affected:** open positions and orders, closing, SL to BE, moving or adding stops and targets, cancelling, and conditions or strategies already running.
- Once enabled, it stays enabled until the app is reloaded.

---

## UI Layout

```
┌───────────────────────────┐
│  Instrument               │
│  [NQ ▼ (search…)    ]     │
│                           │
│  Order Type               │
│  [ Market ]  [ Limit  ]   │
│                           │
│  Limit Price  (Limit tab) │
│  [  18 420.00          ]  │
│                           │
│  Contracts                │
│  [ ▼ ]  [ 1 ]  [ ▲ ]     │
│                           │
│  Bracket Settings  ⚙      │
│  SL: 20 ticks             │
│  TP1: 30 ticks            │
│  TP2: 60 ticks            │
│                           │
│  [ Preview ]  ☐           │
│                           │
│  [  Buy +1 Market  ]      │  (dark green)
│  [  Sell -1 Market ]      │  (dark red)
│                           │
│                           │
│  ── Position ─────────    │
│  ┌─ card ───────────────┐ │
│  │ [LONG] −3 @ 25,052   │ │
│  │     +140.00 $         │ │
│  └──────────────────────┘ │
│  [🛡 SL to BE] [✕ Close]  │
└───────────────────────────┘
```

---

## Sub-Components

### `InstrumentSelector`
- Searchable dropdown backed by `/api/Contract/search`
- Typing debounces 300 ms then fetches matching contracts
- Shows contract name + description in options
- Uses `fixed` prop to bind to `orderContract`
- When linked to a chart, selecting an instrument here also updates the linked chart's contract
- Selection is persisted across refreshes (both localStorage and backend file)
- On change: chart reloads bars for the new contract

### `LinkChartButton`
- Chain-link icon positioned absolutely in the upper-right corner of the Instrument section (`top: -2, right: -4`)
- Toggles `orderLinkedToChart` between `null` and the currently selected chart (`'left'` | `'right'`)
- When active for the selected chart: orange (`#f0a830`); otherwise dim (`#787b86`)
- Smooth stroke color transition (`transition: stroke 0.2s ease`) for a polished toggle effect
- Same SVG icon for both states — color-only toggle
- Bidirectional sync: chart→order panel (via `useEffect`) and order panel→chart (via `setLinkedChartContract` in `InstrumentSelector`)

### `OrderTypeTabs`
- Two tabs: **Market** | **Limit**
- Selected tab: `bg-[#c8891a] text-black font-medium` (orange accent), unselected: `bg-[#111] text-[#787b86]`
- Limit tab reveals a limit price text input (`type="text"` with `inputMode="decimal"`, no native spinner) with `marginTop: 20px` gap
- Limit price input: centered text, `text-sm`, `py-2.5` vertical padding, placeholder "Enter price"

### `OrderSizeInput`
- One size box (`SpinnerInput`, drag or click the hover arrows); whole contracts (min 1) or a decimal size
- Value stored as `orderSize` in Zustand

#### Quick sizes (`QuickSizes`)
- Joined row of one-click sizes under the box, with a pencil at its right
- The pencil opens an inline editor: change, remove or add values (max 6); **Reset** loads the defaults,
  **Save** (or Enter) keeps them, **Cancel** (or Escape) discards
- Saved values are cleaned (positive, unique, sorted, within the symbol's limits); an empty list restores the defaults
- Separate lists for money, for whole contracts, and for each coin / lot symbol (`utils/quickSizes.ts`),
  stored as `quickSizes` in Zustand and synced with the user's settings

#### Size by quantity or by money
Instruments with decimal sizes (Hyperliquid coins, cTrader lots) have a **[BTC | USD]** switch inside
the size box (the second choice is the account's currency). Whole futures contracts don't: quantity only. The
switch is also hidden for a cTrader symbol whose currency can't be converted (tick value 0).

- The value in the box carries its unit: the currency sign before an amount (`$ 17.87`), the coin or `lots`
  after a quantity (`0.00033 BTC`).
- In money mode the box and quick buttons (25 … 1000 by default) take the order's value; the quantity follows the
  price (limit price, or the last trade for market orders), rounded **down** to the symbol's step.
- `orderSize` stays the quantity everything else uses (`utils/amountSizing.ts`). Changing the size from
  the chart (+ / −) updates the amount.
- Buy / Sell and chart orders are blocked, with the reason under the box, when there is no price yet or
  the amount is outside the symbol's smallest / largest size.
- Picking another symbol keeps the amount and drops the previous symbol's price and limit price.

### `BracketSettingsModal`
- Full-screen modal for creating/editing bracket presets (`w-[480px]`, `rounded-2xl`)
- **Unit toggle** (segmented pill in header, right-aligned): `pts` | `ticks` | `%` — default `pts`
  - `pts`: raw points, stored as-is
  - `ticks`: multiplied/divided by `ticksPerPoint` from `getTicksPerPoint(orderContract)` (falls back to 4)
  - `%`: converts via `lastPrice` from store as reference price; tab is **disabled** when no price is available
  - Unit mode is **display-only** — all values in `BracketConfig` are always stored in points
  - Mode resets to `pts` every time the modal opens
- **Stop Loss section**: `Distance ({unit})` input + Order Type dropdown (Stop Market / Trailing Stop) — side-by-side grid
- **Take Profits section**: each target rendered as a `grid-cols-2` — `Target N ({unit})` input on left, `Quantity` on right (× delete button in the Quantity label row) — same visual style as SL (label above, bordered box input below, no outer card wrapper)
- **Automation section**: condition rules (When/Then pairs) — profit-threshold and custom-offset inputs also respect the active unit mode
- Validation fires on save attempt: preset name required; SL ≥ 1 pt when TPs present; TP pts ≥ 1 and size ≥ 1

### `BracketSummary`
- Preset dropdown (no chevron arrow) + read-only config summary (SL, TPs, conditions)
- **Distance units**: clicking an SL or TP value opens a list (money / pt / %) with the value in each (`BracketDistance`, `utils/bracketUnits`). The pick applies to all rows, condition rules included, and is remembered per sizing kind (`bracketUnits` in the store). Default: money for coins (`quantityUnit: 'units'`), pt for futures and lots. Money follows the order size (a target's share of it; a futures target's contracts); % is of the limit price, else the last price. A unit that can't be worked out is greyed in the list and the row falls back to pt
- Dropdown styled like timeframe selector: `bg-black border-(--color-border) rounded-lg`, items `rounded-md`, selected item `text-(--color-warning) bg-(--color-hover-row)`, hover `bg-(--color-hover-soft)`
- SL values: `text-(--color-btn-sell-hover)` (draft: `text-(--color-sell)`), TP values: `text-(--color-btn-buy-hover)` (draft: `text-(--color-buy)`), conditions: `text-(--color-accent-text)`
- Plus icon opens new preset; hover reveals edit (pencil) and delete (trash) icons per preset
- Delete button: `hover:text-(--color-error)`, auto-deselects if deleting the active preset
- **Suspended state**: When a position is open (`suspendPreset` sets `activePresetId` to null and stores the previous id in `suspendedPresetId`), the config summary remains visible but dimmed (`opacity-35`, `pointer-events-none`) to prevent layout shift. The dropdown still shows the suspended preset name. When the position closes, `restorePreset` re-activates the preset and the summary returns to full opacity.

### `PreviewCheckbox`
- Toggles `previewEnabled` in Zustand
- When enabled the `PreviewOverlay` in the chart renders ghost lines

### `BlacklistBanner`
- Renders inside the order panel, above the Buy/Sell buttons, **only when the active order contract's root symbol is blacklisted**
- Root symbol extraction: `contract.name.replace(/[A-Z]\d+$/i, '')` (e.g. `NQH5` → `NQ`)
- Styled as a warning strip: amber left border (`2px solid var(--color-warning)`), 8% amber tinted background
- Shows `⊘ {sym} blocked` label + a **Manage** link that opens SettingsModal on the **Trading** tab via `setSettingsInitialTab('trading') + setSettingsOpen(true)`
- Returns `null` if symbol is not blacklisted — zero layout impact

### `BuySellButtons`
- **Buy** (`bg-(--color-btn-buy)`, hover `bg-(--color-btn-buy-hover)`): label `Buy {size}` over the price
- **Sell** (`bg-(--color-btn-sell)`, hover `bg-(--color-btn-sell-hover)`): label `Sell {size}` over the price
- `{size}` follows the size switch and carries its unit (`0.00034 BTC`, `0.05 lots`, `$18.41`); whole futures contracts show the number only
- `text-[11px] font-bold text-(--color-text)`, side-by-side layout
- Both use `activeAccountId`, `activeContractId`, `orderSize`, and the active
  bracket configuration from the store
- Buttons disabled when: not connected, no instrument selected, market is closed, **or active symbol is blacklisted**
- **Market-closed state**: `useMarketStatus(marketType)` (1 s reactive hook) returns `{ open }` and drives `canPlace`. The `marketType` (`'futures' | 'crypto'`) is read from the active contract — crypto markets are always open. When closed, buttons are `disabled:opacity-50`. No banner is shown — the chart's MarketStatusBadge (red/green dot) already communicates market status. A second `getSchedule(marketType).isOpen()` call inside `handlePlace` guards against the race where the hook value is stale at click time.
- **Blacklist guard**: `isBlacklisted(contractSym)` from `blacklistSlice` is checked both in `canPlace` (disables buttons) and inside `handlePlace` (throws if bypassed). `placeOrderWithBrackets` also re-checks on the client side before submitting.
- On placement failure: shows error toast alongside inline error text

### `PositionDisplay`
- Shows current net position for the active account + instrument
- **Position lookup** filters by both `activeAccountId` and `contractId` (with `String()` coercion — SignalR may send contractId as number while REST API returns string)
- **Card layout**: `bg-(--color-surface)` card with `border-(--color-border)` and a 3px left accent bar colored by direction (green for long, red for short)
  - **Header row**: centered colored direction badge pill (Long=`--color-buy`, Short=`--color-btn-sell`) + position size/entry in `−3 @ 25,052.75` format
  - **P&L hero**: centered large 18px bold number with directional color (green/red/muted) on a subtle tinted background (`rgba` of buy/sell at 8% opacity). **Clickable** — toggles between dollar P&L (e.g. `+312.50 $`) and raw price-move points (e.g. `+12.50 pts`). State is local (`useState`). Tooltip hints at the next mode. The price move in percent of the entry price sits beside it in both modes.
- **Close** button: solid red `bg-(--color-btn-sell)` with white text and ✕ icon. Market order to flatten position, always visible when position exists. Shows error toast on failure.
- **SL to BE** button: amber outline `border-(--color-warning)/40` with amber text and shield icon. Always visible when a position exists, disabled when not in profit. Shows error toast on failure. All paths snap the entry price to the nearest valid tick via `roundToTick()` before sending (average price can have floating-point drift or be genuinely misaligned after scaling in). Three paths:
  1. **Bracket session active**: delegates to `bracketEngine.moveSLToBreakeven()` (modifies tracked SL order)
  2. **Existing SL order found** (stop type 4/5 on same contract): modifies it to tick-aligned entry price via `orderService.modifyOrder()`
  3. **No SL exists** (naked position): places a new stop order at tick-aligned entry price via `orderService.placeOrder()` (sell stop for long, buy stop for short)
- Both buttons: `py-2.5 text-[11px] font-bold cursor-pointer`, `disabled:opacity-50 disabled:cursor-not-allowed`

---

## State (Zustand)

Order-panel trading state lives in `tradingSlice`. Panel open state (`orderPanelOpen`) lives in `layoutSlice`. See `docs/shared/frontend/` for the full slice breakdown.

```ts
interface OrderPanelState {
  orderContract: Contract | null
  orderLinkedToChart: 'left' | 'right' | null  // which chart is linked (null = independent)
  orderType: 'market' | 'limit'
  limitPrice: number | null
  orderSize: number                   // contracts
  previewEnabled: boolean
  previewSide: OrderSide              // Long / Short for preview lines
  previewHideEntry: boolean           // true when limit order placed with preview
  bracketPresets: BracketPreset[]
  activePresetId: string | null
  suspendedPresetId: string | null    // preset suspended while position is open
  lastPrice: number | null

  // Draft overrides (ephemeral — for preview line dragging)
  draftSlPoints: number | null
  draftTpPoints: (number | null)[]
  setDraftSlPoints: (p: number | null) => void
  setDraftTpPoints: (idx: number, p: number | null) => void
  clearDraftOverrides: () => void

  // Ad-hoc brackets (no preset selected — +SL/+TP from entry label)
  adHocSlPoints: number | null
  adHocTpLevels: { points: number; size: number }[]
  setAdHocSlPoints: (p: number | null) => void
  addAdHocTp: (points: number, size: number) => void
  removeAdHocTp: (index: number) => void
  updateAdHocTpPoints: (index: number, points: number) => void
  clearAdHocBrackets: () => void

  // Pending bracket info (tracks SL/TP while entry is pending fill — persisted to sessionStorage)
  pendingBracketInfo: {
    entryPrice: number; slPrice: number | null;
    tpPrices: number[]; side: OrderSide;
    orderSize: number; tpSizes: number[];
  } | null
  setPendingBracketInfo: (preview: ...) => void
  pendingEntryOrderId: number | null
  setPendingEntryOrderId: (id: number | null) => void

  // Actions
  setOrderContract: (contract: Contract) => void
  setOrderType: (t: 'market' | 'limit') => void
  setLimitPrice: (p: number | null) => void
  setOrderSize: (n: number) => void
  togglePreview: () => void
  setPreviewSide: (side: OrderSide) => void
  setActivePresetId: (id: string | null) => void
  suspendPreset: () => void
  restorePreset: () => void
  savePreset: (preset: BracketPreset) => void
  deletePreset: (id: string) => void
  setLastPrice: (p: number | null) => void
}
```

---

## Order Placement Flow

```
User clicks BUY
  └─► client-side guard: getSchedule(marketType).isOpen() → toast + return if closed
  └─► blacklist guard: isBlacklisted(contractSym) → throw if symbol is blocked
  └─► build payload:
        { accountId, contractId, type: 2 (market) or 1 (limit),
          side: 0 (Bid), size, limitPrice? }
  └─► buildNativeBracketParams(config, side, contract)
        ├─► <= 1 TP: returns { stopLossBracket?, takeProfitBracket? }
        │     └─► merged into payload (atomic gateway placement)
        └─► 2+ TPs: returns null
              └─► Arm bracket engine BEFORE HTTP call (buffers early fills)
  └─► POST /proxy/orders/place
  └─► response: { orderId }  (assertSuccess checks gateway success field)
  └─► If 2+ TP path: confirm orderId with bracket engine
  └─► SignalR GotOrder event → updates open orders in store
  └─► On failure → error toast shown, bracket engine disarmed if armed
```

**Native brackets** (0-1 TP): SL and TP are attached atomically to the entry order via gateway-native bracket params. Requires "Auto OCO Brackets" enabled on the account. Gateway handles OCO (SL fill cancels TP, and vice versa).

**Client-side brackets** (2+ TPs): SL + TPs placed as separate orders after entry fill via `BracketEngine`.

**Position close cleanup**: `bracketEngine.clearSession()` returns the set of order IDs it's already cancelling. The subsequent `searchOpenOrders` cleanup pass skips those IDs to avoid double-cancel warning toasts.

**Reconnect resync**: On user hub reconnect, `OrderPanel` re-fetches open orders via `searchOpenOrders()` and replaces the store, and re-fetches open positions via `searchOpenPositions()` using `setOpenPositions()` which replaces all positions for the account. This removes stale position lines for positions that closed while offline (e.g. SL/TP hit during disconnect). Prior to this, only orders were replaced — positions used `upsertPosition` which never removed closed ones.

**Position inference trades**: `inferPositionsFromOrders` reads `sessionTrades` from the store first; if empty (race with `App.tsx`), it fetches trades inline via `tradeService.searchTrades()`. Only the most recent opening trades (newest-first) up to the position size are used for the weighted average — earlier round-trip trades from the same session are excluded.

**Last price seed optimization**: The `lastPrice` bars seed is skipped when the chart has the same contract loaded — the chart's quote subscription fills `lastPrice` almost immediately, making the extra bars fetch redundant. The seed only fires when the order panel contract differs from the chart contract.

---

## SignalR Order Event Handler — Bracket Leg Handling

`OrderPanel.tsx` processes every `GotOrder` SignalR event and applies special handling for native bracket legs (SL/TP orders placed atomically alongside the entry via `stopLossBracket`/`takeProfitBracket`).

### Bracket leg detection

Bracket legs are identified by the presence of `order.customTag`:
- **Bracket leg**: `order.customTag` is a non-empty string (e.g. `AutoBracket{guid}-SL` or `AutoBracket{guid}-TP`)
- **Regular order**: `order.customTag` is `undefined` or `null`

All special handling below keys on this distinction.

### REST refresh guard

After any Working (status=1) order event, a 1.5-second delayed `searchOpenOrders` REST call fires to hydrate the store with externally-placed orders that weren't seen via SignalR.

This guard fires **only for `!order.customTag`** (regular Working orders). Bracket legs skip the REST refresh for two reasons:

1. While Suspended (status=8), bracket legs do not appear in `searchOpenOrders` at all — the endpoint only returns Working orders.
2. After transition to Working (post-fill), `searchOpenOrders` returns orders at their gateway-activated prices (the original bracket tick offset), which would overwrite the desired dragged prices stored in `pendingBracketInfo`. The post-fill correction block handles price accuracy for bracket legs instead.

### Post-fill price correction

> **⚠ WARNING — Gateway limitation**: The ProjectX gateway activates SL/TP bracket legs at the original tick offset defined at placement time, regardless of any `modifyOrder` calls made while they were Suspended (status=8). The post-fill correction block in this handler is the only reliable way to apply user-adjusted prices to native bracket orders. Do not remove this block.

When `order.status === OrderStatus.Working && order.customTag`, the handler executes the post-fill correction:

1. Reads `pendingBracketInfo` and `activeAccountId` from the store.
2. For an `-SL` bracket leg: compares `order.stopPrice` against `pendingBracketInfo.slPrice`. If they differ by more than 0.001, calls `orderService.modifyOrder()` with `stopPrice: qo.slPrice` and calls `upsertOrder()` optimistically with the desired price, then returns early.
3. For a `-TP` bracket leg: compares `order.limitPrice` against `pendingBracketInfo.tpPrices[0]`. If they differ by more than 0.001, calls `orderService.modifyOrder()` with `limitPrice: qo.tpPrices[0]` and calls `upsertOrder()` optimistically with the desired price, then returns early.

The early return skips the normal `upsertOrder` path that would write the wrong gateway-activated price into the store. The optimistic update ensures the chart and orders tab show the user's intended price immediately while the `modifyOrder` API call is in flight.

The correction fires exactly once per bracket leg at the moment it transitions to Working — this is the earliest the gateway will honor a `modifyOrder` call, and also the only window before the UI reflects the (incorrect) gateway price.

---

## Limit Order Cancel Cleanup

When a limit order is placed with preview enabled (`previewHideEntry: true`), the SL/TP preview lines remain visible while the order is pending. If the order is cancelled (status 3/4/5):

```
SignalR GotOrder (status = cancelled)
  └─► if previewHideEntry && contractId matches orderContract
        └─► bracketEngine.clearSession()
        └─► clearAdHocBrackets()
        └─► set previewEnabled = false, previewHideEntry = false
```

This cleanup runs in `OrderPanel.tsx`'s order event handler.

---

## Symbol Blacklist

Prevents order placement on specific instruments. Operates on **root symbols** (e.g. `NQ`, not `NQH5`).

### How it works

1. **Store** (`blacklistSlice`): `blacklistedSymbols: string[]` — array of blocked root symbols. Persisted to localStorage. Every mutation (`addToBlacklist`, `removeFromBlacklist`, `clearBlacklist`) calls `syncToBackend()` which POSTs to `/blacklist/sync` (best-effort, does not block the UI).
2. **Backend** (`blacklistService.ts`): Persists to `backend/data/blacklist.json`. In-memory `Set<string>` cache. Also exports `isBlacklisted(contractName)` used by server-side order guards.
3. **UI — BlacklistBanner**: Shown in the order panel above the Buy/Sell buttons when the active contract's root symbol is blocked. Includes a **Manage** link → SettingsModal → Trading tab.
4. **UI — BuySellButtons**: `canPlace` includes `!isBlacklisted(contractSym)`. `handlePlace` re-throws if blocked.
5. **UI — placeOrderWithBrackets**: Re-checks `isBlacklisted` before submitting — defensive guard for call paths that bypass the button.
6. **UI — InstrumentSelector**: Blocked symbols shown with a `blocked` badge in the dropdown (dimmed, not selectable for blocking again).

### Managing the blacklist

Settings → **Trading** tab → **Symbol Blacklist** section:
- Search field (backed by `useInstrumentSearch`) to find and add symbols
- Each blocked symbol shown with an ✕ remove button
- **Clear all** button to unblock everything

### Backend API

| Method | Route | Body | Response |
|--------|-------|------|----------|
| GET | `/blacklist` | — | `{ success, symbols: string[] }` |
| POST | `/blacklist/sync` | `{ symbols: string[] }` | `{ success }` |

---

## API Calls

| Action | Proxy Route | ProjectX Endpoint |
|--------|------------|-------------------|
| Search contracts | GET /contracts/search?q= | POST /api/Contract/search |
| Place order | POST /orders/place | POST /api/Order/place |
| Real-time positions | SignalR user feed | /hubs/user → GotPosition |
| Get blacklist | GET /blacklist | — (local only) |
| Sync blacklist | POST /blacklist/sync | — (local only) |
