# Price Alerts

Server-side price alerts. They run 24/7 inside the backend, independent of the browser, and notify the frontend when they fire.

> Status: backend engine, notifications (toast / sound / desktop), chart lines + right-click "Create alert", alerts list with create form + pause/resume, done.

**Signed-in accounts only.** Guests don't see the alerts button, panel, chart lines or the right-click item, and every `/alerts` route answers `401` to them. Alerts saved by guests before this rule are dropped when the server starts.

## Conditions

Alerts use the same trigger conditions as conditional orders (shared module `backend/src/services/triggerConditions.ts`):

| Condition | Fires when | Checked |
|-----------|-----------|---------|
| `crosses_above` | previous price < level and the high reached since then ≥ level | live, every poll |
| `crosses_below` | previous price > level and the low reached since then ≤ level | live, every poll |
| `closes_above` | a finished bar closes > level | once per finished bar |
| `closes_below` | a finished bar closes < level | once per finished bar |

Every alert has a **timeframe** (`1m`, `15m`, `1h`, `4h`, `D`, …; any `<n>s|m|h|D|W` label, tick charts not supported):
- close conditions use the bar of that timeframe
- cross conditions use it as the repeat window (see below)

Only bars that finish **after** the alert was created are evaluated.

## Repeat (chosen at creation, cannot be changed)

- **once** — fires one time, then status becomes `triggered`
- **every_time** — stays active and keeps firing, **at most once per bar** of its timeframe

A triggered or expired alert can be re-armed with `resume`.

## How it works

1. `alertEngine` wakes every `ALERT_EVAL_MS` (default 1000 ms)
2. Expires alerts past `expiresAt` (checked every `ALERT_POLL_MS`, default 5000 ms)
3. For each instrument with cross alerts: takes the price window since the previous look — last price plus the low/high traded in between — so a spike that touches the level and comes back between two looks still fires. The fired price reported is that high (cross above) or low (cross below).
   - **Live stream first** (`livePriceHub`): the server follows each instrument that has cross alerts on a trade stream — the exchange's public websocket for view-only instruments (one socket per exchange + market, shared by all instruments on it), the broker market hub for broker contracts. Following starts and stops automatically as alerts are created, fire, pause or are deleted.
   - **REST fallback**: while the stream is down or hasn't delivered a trade yet, it reads the last two 1m bars at most every `ALERT_POLL_MS`. The high/low comes from the bars' highs/lows that moved since the previous reading (new bars count in full). A dropped socket clears the stream's price, so the next look re-seeds from REST instead of trusting a gap.
   - Broker contracts are only checked while one of the alerts' owners has their own broker connection (stream and REST alike).
   - A window where nothing traded beyond the previous price is skipped without looking at the alerts.
4. For each instrument + timeframe with close alerts: reads the newest **finished** bar, using the exchange's own bar times (weekly bars start Monday; futures days are 23h sessions). A bar counts as finished once it ended at least `ALERT_BAR_SETTLE_MS` (default 2000 ms) ago. Each bar is evaluated once.
   - Next look: shortly before the next bar's expected end (1/12 of a period early, for sessions that end early), then every period/60 (between `ALERT_POLL_MS` and `ALERT_CLOSE_RETRY_MAX_MS`, default 60 s) until a new finished bar shows up. Market closed (weekends) → keeps retrying at that pace.
5. Fired alerts are pushed over SSE and on the in-process `alertEvents` emitter

Market data:
- live prices: `backend/src/services/livePriceHub.ts` (streams, see above)
- bars (REST fallback, close alerts): `backend/src/services/marketBarSource.ts` — view-only instruments → the exchange's public REST API, no login needed; broker contracts → one of the owners' broker connections

Cost: grows with the number of **instruments** watched, not alerts. Cross alerts: one stream subscription per instrument, no REST requests while the stream is up. Close alerts: one request per finished bar per instrument + timeframe. Checking is in memory: thousands of alerts on one instrument cost a loop over them only when the price moved.

## Ownership and limits

- Each signed-in user only sees and receives their own alerts.
- At most `ALERT_MAX_PER_USER` (default 100) **live** alerts (active + paused) per account. Creating, or re-arming a triggered / expired alert, past the cap → `400` with a message shown as a toast. Triggered / expired alerts don't count.
- `triggerPrice` must be greater than 0.

## API (`/alerts`)

| Method | Path | Body / notes |
|--------|------|--------------|
| GET | `/alerts` | `{ success, alerts }` |
| GET | `/alerts/:id` | `{ success, alert }` |
| POST | `/alerts` | `{ contractId, contractName?, conditionType, triggerPrice, timeframe, repeat: 'once'\|'every_time', label?, expiresAt? }` |
| PATCH | `/alerts/:id` | any of `contractName, conditionType, triggerPrice, timeframe, label, expiresAt` |
| POST | `/alerts/:id/pause` | active → paused |
| POST | `/alerts/:id/resume` | paused / triggered / expired → active |
| DELETE | `/alerts/:id` | |
| GET | `/alerts/events` | SSE stream |

### SSE events

| Event | Data |
|-------|------|
| `snapshot` | all of the caller's alerts (sent on connect) |
| `fired` | `{ alert, price, firedAt }` |
| `updated` | the alert (created, edited, paused, resumed, expired) |
| `deleted` | `{ id }` |

### Alert fields

`id, userId, status ('active' | 'paused' | 'triggered' | 'expired'), triggerCount, lastTriggeredAt, lastTriggerPrice, lastFiredBarSec, createdAt, updatedAt` plus the create fields.

## Notifications (frontend)

When a `fired` event arrives (`useAlertsSync` → `alertNotifier.notify`):

| Channel | When | Notes |
|---------|------|-------|
| Toast | always | "BTCUSDT.P crossed above 65,000" + price, timeframe, label; 10 s |
| Sound | Settings → Alerts → "Play a sound" (default on) | Synthesised two-note chime, Sound-tab volume |
| Desktop notification | Settings → Alerts → "Show a desktop notification" (default off) | Needs browser permission; clicking it focuses the app |

- **Permission** is only requested when the user turns the desktop toggle on. If the browser refuses (or it was blocked earlier), the toggle stays off and the tab explains how to allow it in the browser's site settings. Unsupported browsers / non-HTTPS pages show the toggle disabled.
- **Several tabs open:** every tab shows the toast; only the first tab to see the fire plays the sound and shows the desktop notification (localStorage claim per `alertId:firedAt`).
- Preferences are per browser (localStorage `alert-notification-settings`), like the desktop permission itself.
- Notifications only arrive while the app is open in a tab.

## Chart lines and "Create alert" (frontend)

**Line:** each active or paused alert on the chart's instrument is a dashed white line (paused = faded) with a white price tag on the axis. Label at the right: dark (chart-colored) box with a white outline and white text: clock icon + condition + value (`Cross Above 65,000`, close conditions add ` · 1h`), then a faint divider and a bin cell using the app's standard bin icon. Fired "once" alerts disappear (status `triggered`).

- **Drag** the line or its label → `PATCH /alerts/:id { triggerPrice }`, snapped to tick size. A Cross alert flips Above/Below as it passes the current price (`conditionType` sent too). On failure the line snaps back + error toast.
- **Bin** (grey; turns red with a faint red background on hover) → `DELETE /alerts/:id`.
- Not shown on the backtest chart. View-only instruments are included.

**Right-click menu:** right-clicking anywhere on the price pane opens the chart menu (previously only on candles). "Open bar in timeframe" still only appears when the click is on a candle.

- **Create alert** row shows the price under the cursor. Click → **Create alert modal** (same form as the panel's "+ New"), prefilled with that price, the chart's timeframe, and Cross Above if the price is above the last close, otherwise Cross Below. Condition, price, timeframe, repeat and note can be changed before **Create**. No submenu.
- Repeat choice is remembered as `alertRepeat` in the store and becomes the default next time.
- Cross alerts use the chosen timeframe as their repeat window (`1m` on tick charts).

## Alerts list (frontend)

Right-edge side panel, opened from the alarm-clock button on the right rail (below the watchlist button). Only one side panel is open at a time; both share the same width and drag-to-resize edge.

- **Scope chips:** the instrument on the selected chart (default, matched by exact contract id) or **All** (every alert, every exchange and broker). Choice is saved (`alertsListScope`).
- **Row:** symbol · exchange (logo + name; broker contracts show "ProjectX") · status, then condition + value · timeframe · repeat (+ label if any).
- **Order:** active, paused, triggered, expired; newest change first within each. Triggered / expired rows are faded.
- **+ New** (header) → inline form for the selected chart's instrument: condition, price (snapped to tick size), timeframe (labelled "Repeat window" for Cross conditions), repeat, optional note. Timeframe defaults to the chart's (`1m` on tick charts); repeat defaults to the last one used (`alertRepeat`, shared with the chart menu). The form is transient (not restored on refresh).
- **Pause / Resume** on row hover → `POST /alerts/:id/pause` (active) or `/resume` (paused, triggered, expired = re-arm).
- **Cancel:** × on row hover → `DELETE /alerts/:id`. Errors show a toast.
- Data is `store.alerts`, kept live by `useAlertsSync` (same SSE stream as the chart lines and notifications), so rows update the moment an alert fires, expires or is deleted elsewhere.

## Storage

`alerts` table in the identity database (`backend/data/identity.db`; plain SQL, moves to Postgres with the other tables). One row per alert, deleted with the account.

- Every change is written straight to the database (no batching, nothing to flush on shutdown).
- Only **active** alerts are also held in memory, indexed by instrument, for the engine. Lists, counts and lookups for the API read the database, so memory grows with what is watched, not with alert history.
- Upgrade: an old `backend/data/alerts.json` is imported once on startup (guest and deleted-account alerts skipped) and renamed to `alerts.json.migrated`.

Settings (environment): `ALERT_EVAL_MS` (1000), `ALERT_POLL_MS` (5000), `ALERT_BAR_SETTLE_MS` (2000), `ALERT_CLOSE_RETRY_MAX_MS` (60000), `ALERT_MAX_PER_USER` (100).

## Files

| Path | Purpose |
|------|---------|
| `backend/src/services/triggerConditions.ts` | Shared conditions + timeframe parsing (also used by conditional orders) |
| `backend/src/types/alert.ts` | Schemas + types |
| `backend/src/services/alertStore.ts` | `alerts` table + in-memory index of active alerts |
| `backend/src/services/livePriceHub.ts` | Live price windows from trade streams (public websockets / broker market hub) |
| `backend/src/publicMarket/streams/` | Server copy of the public trade-stream client (`WsFeed.ts`) and per-exchange protocols (`feedSpecs.ts`) |
| `backend/src/services/marketBarSource.ts` | Bars for any instrument (public exchange or broker) — REST fallback and close alerts |
| `backend/src/services/alertEngine.ts` | Check loop, evaluation, stream follow/unfollow, SSE + event emitter |
| `backend/src/routes/alertRoutes.ts` | REST + SSE |
| `frontend/vite.config.ts` | `/alerts` dev proxy |
| `frontend/src/services/alertNotifier.ts` | Toast / chime / desktop notification, settings, permission |
| `frontend/src/components/settings/AlertsTab.tsx` | Settings → Alerts |
| `frontend/src/hooks/useAlertsSync.ts` | SSE stream; hands `fired` events to the notifier |
| `frontend/src/components/alerts/AlertsPanel.tsx` | Alerts list side panel (symbol / all, pause / resume, cancel) |
| `frontend/src/components/alerts/AlertCreateForm.tsx` | "+ New" create form in the panel |
| `frontend/src/hooks/useAlertsAvailable.ts` | Signed-in (and not demo) check used by every alerts UI |
| `frontend/src/utils/alertDisplay.ts` | Shared labels: condition, repeat, status, symbol, exchange |
| `frontend/src/components/side-panel/RightRail.tsx` | Right rail buttons (watchlist, alerts) |
| `frontend/src/components/side-panel/SidePanelShell.tsx` | Shared side panel container + resize edge |
| `frontend/src/store/slices/layoutSlice.ts` | `alertsPanelOpen`, `alertsListScope` |
| `frontend/src/services/alertService.ts` | REST + SSE client, types |
| `frontend/src/store/slices/alertsSlice.ts` | `alerts` list, `alertRepeat` (persisted) |
| `frontend/src/constants/alerts.ts` | Menu condition order, repeat options, line colors, cross direction helper |
| `frontend/src/components/chart/hooks/useAlertLines.ts` | Chart alert lines (drag, bin) |
| `frontend/src/components/chart/ChartContextMenu.tsx` | Right-click "Create alert" row (opens the modal) |
| `frontend/src/components/alerts/AlertCreateModal.tsx` | "Create alert" modal from the chart, wraps `AlertCreateForm` |
| `frontend/src/components/chart/hooks/useChartContextMenu.ts` | Opens the menu anywhere on the pane when alerts are available |
| `frontend/src/components/chart/primitives/PriceLevelPrimitive.ts` | Line primitive (`clock` / `trash` canvas icons) |
| `frontend/src/components/icons/AlarmClockIcon.tsx` | Clock icon (menu) |
