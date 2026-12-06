# Stats Dashboard

A near-full-screen popover triggered by a **Stats** tab in the bottom panel. Displays trading performance metrics, P&L visualizations, and calendar breakdowns. All data is computed client-side from trades already fetched by the Trades tab — no additional API calls.

---

## UX Behavior

- **Stats** appears as a fourth tab in the bottom panel tab bar (after Orders, Trades, Conditions).
- Clicking the Stats tab opens a **popover overlay** that rises from the bottom panel, covering ~96% of the viewport height.
- The main chart and UI remain mounted behind a semi-transparent backdrop (`bg-black/60`).
- The popover is **scrollable** vertically — all stats content lives inside a single scroll container with `maxWidth: 1200` centered.
- Dismiss by: clicking the Stats tab again (toggles back to Trades), pressing Escape, or clicking the backdrop.
- Opening/closing animates with a slide-up transition (`cubic-bezier(0.16, 1, 0.3, 1)`, 300ms).
- Background: `var(--color-popover)`. Cards: `var(--color-table-stripe)` with `border-(--color-border)` and `border-radius: 10px`.

### Date Range

- The popover header includes the **DatePresetSelector** (Today / This Week / This Month), synced with the Trades tab's `tradesDatePreset` in the store.
- Changing the preset in either location updates both — they share the same store field and the same `displayTrades` array.
- No duplicate API calls: TradesTab owns all trade fetching and preset count fetching. StatsPopover reads `displayTrades` and `presetCounts` from the store — zero API calls.
- `presetCounts` lives in `layoutSlice` so both TradesTab's and StatsPopover's `DatePresetSelector` share one source of truth.

---

## Sections

### 1. KPI Cards

3-column grid of dark cards (`var(--color-table-stripe)`), each with `20px 24px` padding and `10px` border-radius.

**Row 1:**

| Card | Content |
|------|---------|
| **Total P&L** | Large 28px colored dollar value, vertically centered |
| **Trade Win %** | 28px percentage + SVG gauge donut (270° arc, green win / red loss). Winners count (green) at top-left of arc, losers count (red) at bottom-right |
| **Avg Win / Avg Loss** | Side-by-side: `+$65.92 / -$24.72` in green/red at 28px. Below: `Avg RR: X.XXR` in 13px muted text with bright animated value |

**Row 2:**

| Card | Content |
|------|---------|
| **Profit Factor** | 28px value, green if ≥ 1, red if < 1. Shows "∞" if no losses |
| **Best / Worst Trade** | Two 20px values side-by-side with vertical divider. Timestamps below each. Header includes a **$ / points toggle** (orange `--color-warning` for active, muted for inactive) to switch ranking between net dollar P&L and raw price-move points. Trades with no known entry price show `—` in points mode. **Color reflects actual sign**: best trade is green only if `totalNet > 0`, red if negative (e.g. all losses — best = least-bad loss). |
| **Streaks & Drawdown** | Row layout: Win Streak, Loss Streak (with separator), Max Drawdown |

Card titles: 14px, `font-weight: 600`, `color: var(--color-text)`.

### 2. Equity Curve / Daily P&L Chart

Canvas-rendered chart (240px tall) inside a card with a segmented toggle (Equity / Daily). When the date filter is **Today**, the toggle is hidden and the chart is locked to equity curve mode (a single daily bar would be useless).

**Equity Curve mode:**
- X-axis: **TradingView-style date labels** — day numbers (e.g. "25", "26") appear along the bottom when trades span multiple days. When the month changes, the month abbreviation is shown instead (e.g. "Apr"). When the year changes, the year is shown (e.g. "2026"). Labels enforce a minimum 40px gap to avoid overlap. Date labels are pre-computed via `precomputeTimeLabels()` (called once per data change via `useMemo`) to avoid expensive `Intl` calls during animation frames.
- Y-axis: cumulative net P&L (dollar sign on right, e.g. `40$`). Font: 13px.
- Line color changes per-segment: **green above zero, red below zero**. Segments crossing zero are split at the intersection.
- Area fill: green gradient above zero line, red gradient below — rendered via canvas clipping.
- **Centered node spacing**: with few trades, points cluster near the center (48px apart) instead of stretching edge-to-edge. As trade count grows, the chart fills the full width naturally.
- Data point dots when ≤ 30 trades.
- Interactive **crosshair** on hover: drawn on a transparent overlay canvas. Dashed vertical + horizontal lines, highlighted dot. Crosshair X-axis label shows **date + time** (e.g. "Mar 25, 10:30 AM"). **Header tooltip** shows cumulative P&L at the hovered point (colored green/red) inline in the title bar — no floating tooltip.
- Grid lines: `rgba(255,255,255,0.12)`, 1px width.
- Animation plays only on data/mode changes, not on resize (prevents double-animation glitch when toggling date filters).

**Balance mode** (third tab, only for brokers that report a balance history — currently Hyperliquid): the account balance stepping at every trade close and every deposit/withdrawal of the selected period, worked back from today's balance (so each filter shows its own curve; exchange funding payments aren't included). A **Deposits & withdrawals** toggle sits at the right of the tab bar. **On** (default): the real balance, with a green **D** / red **W** badge on the line at each deposit/withdrawal (hover shows "Deposit +$25.00" beside the value), and a line below with Deposited / Withdrawn / Net. **Off**: your trading only — the curve starts at the period's starting balance and moves only with trades; the line below shows the trading result and its percent of that starting balance. The tab is hidden when the broker has no history. Fetched from `GET /accounts/balance-history?accountId=` (the one stats call that isn't computed from the Trades tab's data).

**Daily Bar Chart mode:**
- X-axis: calendar date (MM-DD).
- Y-axis: daily net P&L ($).
- Green bars for positive days, red for negative, with rounded corners.
- **Hover**: hovered bar stays full opacity, all others dim to 35%. Full-height column highlight behind the hovered bar. Tooltip shows inline in the header row (centered, fixed-width segments so text doesn't shift between bars).
- **Click**: clicking a bar navigates to the **day detail view** (same as clicking a calendar cell). Cursor shows as pointer.

### 3. PnL Calendar Grid

Table-based calendar heatmap showing daily performance.

- Columns: Sun–Fri + Weekly Total (CME futures open Sunday 6pm ET).
- Rows: one per week within the selected date range.
- Each cell shows: **net P&L** (20px, green/red, with `$` prefix and `+`/`-` sign) + **trade count** (12px, muted).
- Cell background uses desaturated heatmap tones (`--color-heat-green` / `--color-heat-red`) with sqrt intensity scaling so small values are still visible.
- Weekly total column on the right.
- Native `title` tooltip on each cell with date, trade count, and exact P&L.
- **CME session day grouping**: each trade's P&L is credited to the session day it occurred in (6 PM ET open → 4 PM ET close). Trades from 6 PM–midnight ET are advanced to the next calendar day (the session's closing day). Partial-exit trades distribute P&L across session days per individual exit, not all lumped to the last exit. Implemented via `getCmeSessionDay()` in `utils/tradeStats.ts`.

**Day drill-down:** Clicking a calendar cell opens a **day detail view** that replaces the dashboard content:
- **Header**: "← Back" button, full date (e.g. "Monday, March 18, 2026"), net P&L, trade count + W/L.
- **Day equity curve**: uses the shared `EquityCurveCanvas` component (same rendering, tooltip, hover, and centered spacing behavior as the main equity curve — just smaller: 160px tall).
- **Trade list table**: Time, Side, Qty, Entry, Exit, Duration, Net P&L — matching TradesTab column layout with striped rows.
- Click "← Back" to return to the main dashboard.

### 4. Breakdown Analysis

Four cards in a 2×2 grid:

**P&L by Hour** — Horizontal bars per trading hour (ET). Each row: `hour:00` label → proportional green/red bar → dollar value. Tooltip on hover with trade count, net P&L, avg P&L. Row and bar highlight on hover (bar brightens from 50% to 80% opacity). When a day filter is active, the card title shows a small badge (e.g. `Mon`) and only hours from trades on that day-of-week are shown.

**Long vs Short** — Two-column layout with vertical separator:
- Full-width proportional trade count bar at the top (`X Long` / `X Short`).
- Each column: Win Rate mini donut (SVG 64px, neutral `--color-text`) with 18px percentage, Avg Win/Loss 15px inline (`+$X / -$Y`), Total Net 20px. Section sits 60px below the trade count bar for visual balance.

**Performance by Day** — Horizontal bars for Sun–Fri (includes Sunday for CME session open). Each row: day label → proportional bar → avg P&L value. Tooltip with day count, total P&L, avg P&L.
- **Interactive filter**: clicking a day row selects it (highlighted with a colored background + outline, bar brightens, label bolds) and filters the **P&L by Hour** card to only show hours for trades on that day-of-week. Click the same row again, or press **Clear** in the card header, to reset to all-time hourly data.
- Days with no trades are not clickable. Filter state is local to `StatsBreakdowns`.

**Avg Trade Duration** — Winners vs Losers with proportional progress bars showing relative duration.

---

## Trade Grouping Logic

Multiple exits from a single entry are counted as **one trade**. Reuses `buildEntryMap()` from `utils/tradeMatching.ts`.

1. **Entry** = the fill that opens or adds to a position.
2. **Exit** = all fills that reduce that position back to flat.
3. Scaling out counts as one trade with blended exit price (size-weighted), summed P&L, **entry + exit fees**, duration from first entry to last exit.
4. Opening half-turns (`profitAndLoss === null`) and voided trades are excluded.
5. An exit takes one opening fill big enough for it, otherwise adds up the oldest ones; those openings, and fills of one order, become one entry. If the history lacks part of the entry, it stays empty. Only futures are split by CME session day.

### Duration Calculation

Trade duration uses `tradingDurationMs()` from `marketHours.ts`, which excludes CME closed periods:
- **Weekend**: Friday 17:00 ET → Sunday 18:00 ET (49h)
- **Daily maintenance**: Mon–Thu 17:00–18:00 ET (1h each)

This applies to the Trades tab, Stats duration breakdown, and day detail trade tables.

---

## Data Flow

```
User clicks Stats tab
        │
        ▼
Popover opens (slide-up animation)
TradesTab skips row rendering (statsOpen gate)
        │
        ▼
Read displayTrades + presetCounts from layoutSlice
(already fetched/cached by TradesTab — zero API calls from StatsPopover)
        │
        ▼
groupTrades(displayTrades)               ← utils/tradeStats.ts
        │
        ▼
computeStats(grouped)                    ← pure function → TradeStats
        │
        ├──► StatsKpiCards (stats)
        ├──► StatsPnlChart (stats.equityCurve, calendarData)
        ├──► StatsCalendarGrid (calendarData) → click → StatsDayDetail
        └──► StatsBreakdowns (hourlyData, directionStats, dayOfWeekData, durationData)
```

All stats recompute via `useMemo` when `displayTrades` changes. SignalR trade events trigger re-fetch (debounced 500ms) in TradesTab, which updates `displayTrades`, which reactively updates Stats.

### Performance

- **Intl formatter reuse**: `precomputeTimeLabels()`, `buildCalendarData()`, and `buildHourlyData()` use module-level `Intl.DateTimeFormat` instances instead of creating new formatters per call. This avoids ~1000 formatter allocations per render with 200+ trades.
- **TradesTab render gating**: When the stats popover is open (`bottomPanelTab === 'stats'`), TradesTab skips its expensive `buildEntryMap`, trade grouping, and 200+ row rendering — the popover covers the entire screen so those DOM nodes are invisible. Fetch effects still run so `displayTrades` stays current.

---

## Store Changes

Added `'stats'` to the `bottomPanelTab` union type in `layoutSlice`:

```
bottomPanelTab: 'orders' | 'trades' | 'conditions' | 'stats'
```

`presetCounts` (type `Partial<Record<DatePreset, number>>`) stores trade counts per date preset, shared between TradesTab and StatsPopover's `DatePresetSelector`. Populated by TradesTab's fetch effect.

Popover open state is derived from `bottomPanelTab === 'stats'`. Day drill-down state is local to `StatsPopover` (`useState`).

---

## Animations

Entrance animations trigger on mount or when sections scroll into view:

- **Section reveal**: Each section (KPI cards, chart, calendar, breakdowns) is wrapped in `AnimateIn` — fades in + slides up (600ms ease) when it enters the viewport via `IntersectionObserver` (threshold 0.1, triggers once).
- **Number counters**: All dollar values, percentages, and integers animate from 0 to their target over 1200ms with ease-out cubic (`useAnimatedValue` hook using `requestAnimationFrame`).
- **SVG donuts**: Win rate gauge arc and Long/Short mini donuts animate from `strokeDasharray: 0` to their target arc length over 800ms via CSS transition (`cubic-bezier(0.16, 1, 0.3, 1)`).
- **Chart transitions**: Switching between Equity and Daily mode animates over 700ms (ease-out cubic). Equity curve values scale from 0 (flat at zero line) to full. Daily bars rise from the zero line to their full height. Uses `requestAnimationFrame` loop with a `progress` parameter passed to the draw functions.

---

## Files

| File | Purpose |
|------|---------|
| `components/stats/StatsPopover.tsx` | Popover container — backdrop, scroll, animation, dismiss, day drill-down state |
| `components/stats/StatsKpiCards.tsx` | 3×2 grid of KPI cards with SVG donut, animated counters |
| `components/stats/EquityCurveCanvas.tsx` | Shared equity curve: canvas drawing function + React component with hover, crosshair, header tooltip, date-on-X-axis. Exports `precomputeTimeLabels()` for caching Intl date formatting outside animation frames |
| `components/stats/StatsPnlChart.tsx` | Equity curve (via shared component) + daily bar chart with entrance animation + clickable daily bars |
| `components/stats/StatsCalendarGrid.tsx` | Weekly calendar heatmap with clickable day cells |
| `components/stats/StatsDayDetail.tsx` | Day drill-down: equity curve (via shared component) + trade list table |
| `components/stats/StatsBreakdowns.tsx` | 2×2 grid: P&L by Hour, Long vs Short (with mini donuts), Day of Week, Duration |
| `components/stats/AnimateIn.tsx` | Scroll-triggered fade-in + slide-up wrapper using IntersectionObserver |
| `components/stats/statsHelpers.ts` | Shared utilities: `pnlColor()`, `fmtDollar()`, `niceStep()`, `hexToRgba()`. `fmtDollar()` formats as `+$X.XX` / `-$X.XX` / `$0.00` — all inline P&L formatting must use this sign convention (`+` for positive, `-` for negative, none for zero). `AnimatedDollar` in `StatsKpiCards` follows the same convention: renders `+$X.XX`, `-$X.XX`, or `$0.00`. |
| `utils/tradeStats.ts` | Pure functions: `groupTrades()`, `computeStats()`, `buildCalendarData()`, `buildHourlyData()`, `buildDirectionStats()`, `buildDayOfWeekData()`, `buildDurationComparison()`. `computeStats()` returns `bestTradeByPoints` / `worstTradeByPoints` (ranked by `pointsGained` — direction-aware price move, null if entry price unknown). |

All components live under `frontend/src/components/stats/`.

---

## Font Size Hierarchy

Consistent across the entire dashboard — minimum 12px, no squinting:

| Size | Role |
|------|------|
| **28px** | Hero KPI numbers (Total P&L, Win %, Avg Win/Loss, Profit Factor) |
| **20px** | Calendar P&L values, Best/Worst trade values |
| **16px** | Streaks, Total Net in breakdowns |
| **14px** | Card/section titles, win rate percentages, avg win/loss values |
| **13px** | Calendar headers, trade list cells, duration values |
| **12px** | Minimum — all labels, row text, toggle buttons, timestamps, tooltips |
