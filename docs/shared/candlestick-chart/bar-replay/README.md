# Feature: Bar Replay

Replay a chart's past bars one at a time, as if the market were live from a chosen point. Used to practise reading price action without seeing what comes next.

**Status**: Implemented (playback only; no practice trading yet)

---

## How it works for the user

1. **Replay** button in the chart toolbar (between Indicators and Strategy). It acts on the selected chart and turns orange while on. Clicking it again exits.
2. **Curtain.** A vertical orange line appears, with the bars to its right dimmed and its bar's date shown on the time axis. The line **follows the mouse**. **Click** a bar to place it there; it then stays put, so the mouse can reach play. Clicking the chart again frees it to follow the mouse. The hint at the top says which state it is in. The chart can still be panned (drag) and zoomed while choosing; only a click without dragging places the line.
3. **Start** with play, or Enter. Every bar after the line is hidden.
4. **Control bar** (bottom centre of the chart):

```
┌──────────────────────────────────────────────────────────────┐
│ [<|>] │ [<] [▶] [>] │ [ − │ 1x │ + ] │ 30 Nov '26 14:21 │ [X] │
└──────────────────────────────────────────────────────────────┘
  new     prev play next        slower menu faster   current bar   exit
  start   bar  pause bar
```

- **New start** brings the curtain line back at the current replay bar, following the mouse (button orange while choosing).
- **Prev / next** move one bar (while choosing they move the line one bar and place it). Disabled while playing.
- **Speed**: 0.5x, 1x, 2x, 3x, 5x, 10x (1x = one bar per second). Shown in an outlined box: click the number for the menu, or − / + to go one step slower / faster (greyed out at the ends). Remembered in the browser.
- Playback stops by itself when it catches up with the live bar.
- **Exit** returns to the live chart, including every bar that arrived during the replay.

Keyboard (changeable in Settings → Shortcuts, "Bar replay"): Enter = start from the line, Space = play/pause, → / ← = next / previous bar, ↑ / ↓ = faster / slower.

The replay ends by itself when the chart's instrument or timeframe changes, or the market connection reconnects.

---

## What changes on the chart during a replay

| Part | During replay |
|---|---|
| Candles | Only bars up to the replay bar |
| Zoom / view | Kept exactly as it was when the replay started. The price scale is frozen; its previous auto-fit setting comes back on exit |
| Volume histogram | Stops at the replay bar |
| Price label on the price scale | Replay bar's close, no countdown |
| OHLC values in the header | Replay bar when not hovering |
| Live ticks | Still received and stored, not drawn |
| Order lines, alerts, drawings, market depth | Unchanged (still live) |

---

## Code

| File | Role |
|---|---|
| `frontend/src/components/chart/replay/replayStore.ts` | Small standalone store: which chart is in replay, phase (`picking` / `paused` / `playing`), speed. Not persisted, so a reload ends the replay. |
| `frontend/src/components/chart/replay/useBarReplay.ts` | Per-chart logic: enter/leave replay, step, playback timer, auto-exit, keyboard. |
| `frontend/src/components/chart/replay/BarReplayOverlay.tsx` | Curtain line + dimmed area + control bar. |
| `frontend/src/components/chart/ChartToolbar.tsx` → `ReplayButton` | Toolbar toggle. |

### Mechanism

- `refs.replay` (in `ChartRefs`) holds `{ endSec }` while a replay runs. `null` = live.
- `windowCandles(bars, start, endSec)` in `barWindow.ts` cuts bars after `endSec`. Every place that redraws the whole series passes `replayEndSec(refs)`: scroll-back window widening, older-history loading, gap backfill, and Go-to date.
- `useRealtimeQuotes` keeps updating `refs.bars` / `refs.lastBar` but skips drawing bars and the live price label while `refs.replay` is set. That way leaving the replay is just a redraw of `refs.bars`.
- Next bar = `series.update()`. Previous bar = redraw up to the earlier bar.
- The future whitespace (empty time slots after the last candle) is regenerated from the replay bar with `setFutureWhitespace()`, so the time axis continues right after it.
- `VolumePrimitive` takes a second getter for the replay end time.

### Not done yet

- Practice trading during a replay (simulated orders and P&L).
- Keeping the replay when switching timeframe.
- Hiding drawings, alerts or market depth that belong to later times.
