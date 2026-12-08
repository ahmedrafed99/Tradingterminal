# Feature: API Layer

All communication with exchange gateways is centralised here.
The frontend never calls exchanges directly — it calls the local Express proxy,
which adds credentials and forwards the request.

---

## Structure

```
frontend/src/services/
├── api.ts                  ← base axios instance with error-handling interceptor
├── authService.ts          ← connect / disconnect / status / listExchanges
├── accountService.ts       ← list accounts
├── marketDataService.ts    ← bars history + contract search
├── orderService.ts         ← place / cancel / modify / list
├── realtimeService.ts      ← realtime hub manager (delegates to active adapter)
├── positionService.ts      ← open positions (REST)
├── tradeService.ts         ← trade history
├── persistenceService.ts   ← load / save settings to backend file
├── credentialService.ts    ← load / save / clear encrypted credentials
├── conditionService.ts     ← conditional orders CRUD + SSE events
├── databaseService.ts      ← local SQLite candle storage, backfill, backup
│
│   (lockout calls are made inline in TopBar + LockoutButton via the base api instance)
├── newsService.ts          ← economic calendar events (cached)
├── audioService.ts         ← voice notification playback on fills
├── pendingBracket.ts       ← bracket plan for the server-side bracket engine
├── conditionTickForwarder.ts ← WebSocket bridge forwarding quote ticks to condition engine
├── closeActions.ts         ← the one path for user-requested position closes
└── manualCloseTracker.ts   ← tracks manual position closes (prevents wrong sound alerts)

frontend/src/adapters/
├── types.ts                ← Canonical types (Quote, RealtimeOrder, etc.) + RealtimeAdapter interface
├── registry.ts             ← get/set active RealtimeAdapter
└── projectx/
    └── realtimeAdapter.ts  ← ProjectX SignalR implementation (normalizes IDs to strings)

backend/src/
├── index.ts                ← Express app, mounts routes + adapter realtime handlers
├── validate.ts             ← Zod validation middleware (validateBody, validateQuery)
├── middleware/
│   └── withConnection.ts   ← Auth guard: checks adapter is connected, returns 401 if not
├── types/enums.ts          ← OrderType, OrderSide enums
├── adapters/
│   ├── types.ts            ← ExchangeAdapter interface (auth, accounts, orders, etc.)
│   ├── registry.ts         ← Multi-adapter map: getAdapter(id?) / setAdapter(id, adapter)
│   ├── factory.ts          ← createAdapter(exchange) — routes to correct factory
│   └── projectx/           ← ProjectX implementation of ExchangeAdapter
│       ├── index.ts        ← createProjectXAdapter() factory
│       ├── auth.ts         ← JWT token store + /api/Auth/loginKey; extracts userId from login response or JWT claims
│       ├── accounts.ts     ← /api/Account/search
│       ├── marketData.ts   ← bars (dual-endpoint fallback: primary + chartapi.topstepx.com) + contract search/available/byId
│       ├── orders.ts       ← place / cancel / modify / searchOpen (converts string IDs → numeric)
│       ├── positions.ts    ← /api/Position/searchOpen (converts string IDs → numeric)
│       ├── trades.ts       ← /api/Trade/search (converts string IDs → numeric)
│       └── realtime.ts     ← SignalR negotiate proxy + WS upgrade handler
├── routes/
│   ├── authRoutes.ts       ← multi-exchange connect/disconnect/status/exchanges/default
│   ├── accountRoutes.ts
│   ├── marketDataRoutes.ts ← bars history + automatic quarterly rollover backfill + chartapi debug proxy
│   ├── orderRoutes.ts
│   ├── positionRoutes.ts   ← GET /positions/open (searchOpen)
│   ├── tradeRoutes.ts
│   ├── newsRoutes.ts       ← economic calendar proxy (GET /news/economic)
│   ├── settingsRoutes.ts   ← file-based settings persistence (GET/PUT, Zod validated)
│   ├── credentialRoutes.ts ← encrypted credential storage (GET/PUT/DELETE, AES-256-GCM)
│   ├── databaseRoutes.ts   ← SQLite backfill, sync, candles, backup (10 endpoints)
│   ├── drawingRoutes.ts    ← inter-client drawing queue (add/pending/clear)
│   ├── conditionRoutes.ts  ← condition CRUD + SSE events + pause/resume
│   └── lockoutRoutes.ts    ← Account lockout: add + active check (TopstepX's own, or the server's)
├── services/
│   ├── backfillService.ts  ← bar history fetching with progress tracking + rollover mapping
│   └── conditionEngine.ts  ← condition evaluation and order placement
└── data/
    ├── user-settings.json  ← persisted settings (gitignored, auto-created)
    └── .credentials.enc    ← AES-256-GCM encrypted credentials (machine-derived key)
```

Routes are exchange-agnostic — they call `getAdapter().domain.method()` instead of axios directly. The adapter is selected during `/auth/connect` via `createAdapter(exchange)` from `factory.ts`. All authenticated routes use `withConnection()` middleware from `middleware/withConnection.ts` (auth guard — returns 401 if no adapter connected). Input validation uses `validateBody()` / `validateQuery()` from `validate.ts` with Zod schemas.

---

## Rate Limiting

Two `express-rate-limit` limiters protect the ProjectX API quota from runaway frontend loops:

| Limiter | Routes | Window | Max | Error message |
|---------|--------|--------|-----|---------------|
| `orderLimiter` | `/orders` | 1 sec | 10 | `Order rate limit exceeded (10/sec)` |
| `apiLimiter` | `/market`, `/positions`, `/trades`, `/accounts` | 1 sec | 30 | `API rate limit exceeded (30/sec)` |

Both return standard `RateLimit-*` headers and a JSON body `{ success: false, errorMessage: "..." }` when exceeded. Applied as middleware in `index.ts` before route handlers.

---

## Multi-Exchange Architecture

### ID System

All entity IDs (accounts, orders, positions, trades) are **strings** throughout the entire codebase. This supports exchanges that use non-numeric IDs (hex addresses, UUIDs). ProjectX adapters convert numeric IDs to strings at the boundary:
- **Backend**: `String(id)` / `Number(id)` in `backend/src/adapters/projectx/*.ts`
- **Frontend REST**: `String(id)` mapping in `accountService`, `orderService`, `positionService`, `tradeService`
- **Frontend SignalR**: `String(id)` in `realtimeAdapter.ts` event handlers

### Adapter Registry

The backend registry (`adapters/registry.ts`) is a `Map<string, ExchangeAdapter>`:
- `setAdapter(exchangeId, adapter)` — register a connected exchange
- `getAdapter(exchangeId?)` — get by ID, or default if omitted
- `removeAdapter(exchangeId)` — disconnect specific exchange
- `isConnected(exchangeId?)` — check specific or any
- `listConnected()` — all connected exchange IDs
- First connected exchange becomes the default; `setDefaultExchangeId()` to change

### Adapter Factory

`adapters/factory.ts` maps exchange names to factory functions:
```ts
createAdapter('projectx')  → createProjectXAdapter()
// Future: createAdapter('hyperliquid') → createHyperliquidAdapter()
```

### ConnectParams

Generic credential model — each adapter reads what it needs:
```ts
interface ConnectParams {
  exchange: string;
  credentials: Record<string, string>;  // exchange-specific key/value pairs
  baseUrl?: string;
}
```
ProjectX adapter reads `credentials.username` and `credentials.apiKey`.

### ExchangeRealtime (optional)

The `realtime` field on `ExchangeAdapter` is optional. Exchanges that don't use SignalR (e.g. crypto with raw WebSockets) can omit it. The server's hub proxy and WS upgrade handler check for existence before delegating.

---

## Frontend Services

### `authService.ts`

```ts
connect(userName: string, apiKey: string, baseUrl?: string, exchange?: string): Promise<void>
disconnect(exchange?: string): Promise<void>
getStatus(): Promise<AuthStatus>
listExchanges(): Promise<{ exchanges: string[]; connected: string[] }>
```

### `accountService.ts`

```ts
searchAccounts(): Promise<Account[]>   // IDs stringified at boundary, dedup()-wrapped
```

### `marketDataService.ts`

```ts
retrieveBars(params: {
  contractId: string
  unit: 1|2|3|4|5|6          // Second|Minute|Hour|Day|Week|Month
  unitNumber: number
  startTime: string           // ISO 8601
  endTime: string
  limit?: number              // max 20,000
  includePartialBar?: boolean
}): Promise<Bar[]>

searchContracts(query: string): Promise<Contract[]>       // normalized with computed fields
listAvailableContracts(): Promise<Contract[]>              // normalized with computed fields
```

**Connection gate**: Both `retrieveBars` and `searchContracts` calls are gated on `connected` state in all consumer hooks/components. No market data requests fire while disconnected.

**`retrieveBars` cache** (keyed by `contractId:unit:unitNumber`, 60s TTL):
1. In-memory `Map` (fastest, lost on refresh) → 2. `sessionStorage` (survives refresh) → 3. In-flight dedup → 4. Network fetch.
Chart renders instantly on page refresh from sessionStorage cache.

**`searchContracts` cache** (keyed by `QUERY:live`, 2min TTL):
1. In-memory `Map` → 2. In-flight dedup → 3. Network fetch.
App.tsx resolves NQ in a single effect that sets both `contract` and `orderContract`. Pinned instrument resolution (`useInstrumentSearch`) hits the cache populated by this initial search.

**`credentialService` cache**: `load()` caches credentials in memory after first fetch; `save()`/`clear()` update the cache. Avoids re-fetching on SettingsModal re-opens.

**`getStatus` / `loadSettings` / `searchTrades` / `searchAccounts` / `conditionService.getAll` dedup**: All use in-flight promise dedup — concurrent calls (e.g. from React StrictMode double-mounting) share a single network request. `searchTrades` dedup is keyed by the full URL (account + timestamps).

### `orderService.ts`

```ts
placeOrder(params: {
  accountId: string
  contractId: string
  type: 1|2|4|5               // Limit|Market|Stop|TrailingStop
  side: 0|1                   // Bid(buy)|Ask(sell)
  size: number                // fractional allowed (crypto)
  limitPrice?: number
  stopPrice?: number
  stopLossBracket?: { ticks: number; type: number }  // tick-offset (ProjectX) or { price } (HL)
  takeProfitBrackets?: { ticks: number; type: number }[]  // array; adapters convert to exchange format
}): Promise<{ orderId: string }>

cancelOrder(accountId: string, orderId: string): Promise<void>

modifyOrder(params: {
  accountId: string
  orderId: string
  size?: number
  limitPrice?: number
  stopPrice?: number
  trailPrice?: number
}): Promise<void>

searchOpenOrders(accountId: string): Promise<Order[]>   // IDs stringified at boundary
```

### `realtimeService.ts`

Singleton that delegates to whichever `RealtimeAdapter` is registered.
Currently connects through the backend proxy at `/hubs/*` — JWT is injected server-side.

```ts
connect(): Promise<void>
disconnect(): Promise<void>
isConnected(): boolean

// Market subscriptions
subscribeQuotes(contractId: string): void   // Also subscribes to SubscribeContractTrades
unsubscribeQuotes(contractId: string): void
subscribeDepth(contractId: string): void    // Volume profile data
unsubscribeDepth(contractId: string): void

// User subscriptions
subscribeUserEvents(accountId: string): void

// Event handlers (register/unregister)
onQuote(handler):    void    offQuote(handler):    void
onDepth(handler):    void    offDepth(handler):    void
onOrder(handler):    void    offOrder(handler):    void
onPosition(handler): void    offPosition(handler): void
onAccount(handler):  void    offAccount(handler):  void
onTrade(handler):    void    offTrade(handler):    void

// Reconnect callbacks
onUserReconnect(handler: () => void): void
offUserReconnect(handler: () => void): void
onMarketReconnect(handler: () => void): void
offMarketReconnect(handler: () => void): void

// Utility
ping(): Promise<number>   // WebSocket round-trip latency in ms
```

**Price update strategy:** `subscribeQuotes()` subscribes to both `SubscribeContractQuotes` and `SubscribeContractTrades` on the market hub. `GatewayQuote` events are the primary price source (carry full market snapshot: bid/ask/high/low/volume). `GatewayTrade` events are the fallback — when quotes go silent (e.g. stable spread, daily maintenance close), trade prices are used to synthesize quote objects so `lastPrice` stays current. Both feed into the same `quoteHandlers`. The adapter caches the last quote per contract so synthetic quotes from trades carry forward bid/ask/high/low values.

**Handler signatures:**
```ts
QuoteHandler    = (contractId: string, data: Quote) => void
DepthHandler    = (contractId: string, entries: DepthEntry[]) => void
OrderHandler    = (order: RealtimeOrder, action: number) => void
PositionHandler = (position: RealtimePosition, action: number) => void
AccountHandler  = (account: RealtimeAccount, action: number) => void
TradeHandler    = (trade: RealtimeTrade, action: number) => void
```

All IDs in realtime events are strings (converted from ProjectX numeric IDs in the adapter).

Automatically resubscribes all active subscriptions on reconnect.
Fires `userReconnectHandlers` after user hub reconnect (used by `OrderPanel` to re-fetch open orders and infer positions).
Null entries in `GatewayDepth` arrays are filtered before dispatching to handlers.

---

## Backend Proxy Routes (Express)

All routes call the active `ExchangeAdapter` via `getAdapter()` from the adapter registry. The routes handle Zod validation, auth guards, and error responses — the adapter handles the actual gateway communication.

### Health

| Method | Path | Description |
|--------|------|-------------|
| GET | /health | Returns `{ ok, timestamp, connected, conditions: { armed, total }, backfill: { autoSyncRunning } }` |

### Auth

| Method | Path | Body | Description |
|--------|------|------|-------------|
| POST | /auth/connect | { exchange?, credentials?, userName?, apiKey?, baseUrl? } | Creates adapter via factory, connects, registers in registry |
| POST | /auth/disconnect | { exchange? } | Disconnect specific exchange or all |
| GET | /auth/status | — | Connected exchanges + status from each adapter |
| GET | /auth/health | — | Whether each live connection still answers (`{ ok, reason }` per connection id) |
| GET | /auth/exchanges | — | List available + connected exchange types |
| POST | /auth/default | { exchange } | Set the default exchange for unqualified requests |

Legacy fields (`userName`, `apiKey`, `baseUrl`) are supported for backward compatibility and mapped into `credentials`.

### Accounts

| Method | Path | Adapter call |
|--------|------|-------------|
| GET | /accounts | `adapter.accounts.list()` |

### Market Data

| Method | Path | Body / Params | Description |
|--------|------|---------------|-------------|
| POST | /market/bars | retrieveBars params | `adapter.marketData.retrieveBars(params)` — includes dual-endpoint fallback and quarterly rollover backfill |
| GET | /market/contracts/search?q= | — | `adapter.marketData.searchContracts(q, live)` |
| GET | /market/contracts/available | — | `adapter.marketData.availableContracts(live)` |
| GET | /market/contracts/:id | — | `adapter.marketData.searchContractById(id, live)` |
| GET | /market/chartapi-test | `symbol`, `resolution`, `countback`, `from`, `to`, `sessionId`, `live` | Dev/debug: proxies directly to `chartapi.topstepx.com/History/v2` using the stored JWT — returns `{ elapsed, url, data }` |

**Bar fallback:** `POST /market/bars` is exchange-agnostic at the route level. For the ProjectX adapter, `retrieveBars` internally attempts the primary endpoint (`api.topstepx.com`) and falls back to `chartapi.topstepx.com` on hard failure, empty response, or detected trailing gap. See [ProjectX adapter docs](../../exchange-adapters/projectx.md#bar-data--dual-endpoint-fallback) for the full decision tree.

### Orders

| Method | Path | Body | Adapter call |
|--------|------|------|-------------|
| POST | /orders/place | order params (accountId: string) | `adapter.orders.place(params)` |
| POST | /orders/cancel | { accountId: string, orderId: string } | `adapter.orders.cancel(params)` |
| PATCH | /orders/modify | modify params (IDs: string) | `adapter.orders.modify(params)` |
| GET | /orders/open?accountId= | — | `adapter.orders.searchOpen(accountId)` |

### Trades

| Method | Path | Adapter call |
|--------|------|-------------|
| GET | /trades/search?accountId=&startTimestamp= | `adapter.trades.search(params)` |

### Settings (File-Based Persistence)

| Method | Path | Body | Description |
|--------|------|------|-------------|
| GET | /settings | — | Read persisted settings from `backend/data/user-settings.json` (returns `{}` if file doesn't exist) |
| PUT | /settings | full settings object | Write settings to disk (no auth guard — local-only) |

No adapter call — these endpoints read/write directly to the local filesystem. See `../settings-persistence/README.md` for full details.

### Positions

| Method | Path | Adapter call |
|--------|------|-------------|
| GET | /positions/open?accountId= | `adapter.positions.searchOpen(accountId)` |

### Credentials (Encrypted Persistence)

| Method | Path | Description |
|--------|------|-------------|
| GET | /credentials | Load encrypted credentials (AES-256-GCM, machine-derived key). Returns `{ success, data: { userName, apiKey } }` or `{ success, data: null }` |
| PUT | /credentials | Save encrypted credentials. Body: `{ userName, apiKey }` |
| DELETE | /credentials | Clear saved credentials (removes `.credentials.enc` file) |

Encryption uses `scrypt(hostname + homedir + 'trading-terminal')` as key. Format: `iv:tag:ciphertext` (hex). Decryption failures (machine changed) are treated as empty.

### Database (SQLite Backfill & Candle Storage)

| Method | Path | Description |
|--------|------|-------------|
| GET | /database/status | Database state (stored symbols, sizes) |
| POST | /database/fetch | Start bar backfill job for a symbol |
| POST | /database/fetch/sync-all | Trigger sync of all stored symbols |
| GET | /database/fetch/progress | Get fetch job progress |
| POST | /database/fetch/cancel | Cancel active fetch job |
| GET | /database/candles | Query aggregated candles (timeframe, range) |
| DELETE | /database/contracts/:id | Delete contract data from database |
| POST | /database/backup | Create manual backup |
| GET | /database/backup/download | Download database file |
| GET | /database/backups | List existing backups |

### Drawings (SSE Push)

| Method | Path | Description |
|--------|------|-------------|
| GET | /drawings/events | SSE stream — frontend connects on mount, receives drawings in real-time |
| POST | /drawings/add | Push a drawing to all connected frontends instantly via SSE |
| DELETE | /drawings/remove/:id | Remove a specific drawing by id from the chart |
| POST | /drawings/clear-chart | Broadcast clear-all command to all frontends |

**How it works:** The frontend opens an `EventSource` to `/drawings/events` on mount. When `POST /drawings/add` is called, the drawing is broadcast to all connected clients via SSE — no polling, no queue. Drawings appear on the chart instantly.

**POST /drawings/add body:**
```json
{
  "type": "hline",
  "price": 21000,
  "color": "#ff4d4f",
  "strokeWidth": 2,
  "contractId": "CON.F.US.MNQ.M26",
  "text": null,
  "startTime": 0,
  "extendLeft": true
}
```
**POST /drawings/add body (marker):**
```json
{
  "type": "marker",
  "time": 1774304880,
  "price": 24427.25,
  "color": "#4a80b0",
  "label": "Entry  1 @ 24427.25",
  "placement": "below",
  "strokeWidth": 1,
  "contractId": "CON.F.US.MNQ.M26",
  "text": null
}
```
`placement: "below"` anchors the arrow to the candle's low; `"above"` anchors to the high.

Returns `{ "success": true, "id": "<uuid>" }`. The `id` is auto-generated if not provided and can be used with `DELETE /drawings/remove/:id`.

### Lockout

Every broker has the same lockout button; who enforces it differs.

| Broker | Kept and enforced by |
|--------|----------------------|
| TopstepX (ProjectX) | TopstepX itself (`userapi.topstepx.com/PersonalLockout/*`). `userId` is extracted from the JWT on login and injected into the add payload server-side. |
| Hyperliquid, cTrader | This server (`services/lockoutService.ts`, saved in `data/lockouts.json` per app user and account). |

| Method | Path | Body / Params | Description |
|--------|------|---------------|-------------|
| POST | /lockout/add | `{ tradingAccountId, expiresAt }` | Lock the account until `expiresAt` (ISO 8601). |
| GET | /lockout/active/:accountId | — | Returns `{ success, expiryMs: number \| null }` — the latest future expiry in milliseconds, or `null` if not locked. |

**Server-enforced lockouts:** `enforceLockouts` wraps the adapter when it connects, so a locked account gets no new order, change, cancel or close from any source (screen, direct request, conditions, copy trading). A lockout survives a restart and a new one never shortens it. Open positions and orders already at the broker are left as they are. Hyperliquid take profits held back for an entry placed before the lockout are still sent when it fills (they only reduce the position). It does not stop trading on the broker's own site, or someone who can edit files on the server.

**Add payload sent to TopstepX:**
```json
[{
  "tradingAccountId": 20130833,
  "userId": 93360,
  "createdAt": "2026-04-24T14:20:23.604Z",
  "startsAt":  "2026-04-24T14:20:23.604Z",
  "expiresAt": "2026-04-24T16:20:23.604Z"
}]
```

**Active lockout response shape from TopstepX** (array):
```json
[{
  "id": 10447794,
  "tradingAccountId": 20292418,
  "userId": 93360,
  "reason": "Personal",
  "shouldLiquidate": true,
  "createdAt": "2026-04-24T14:15:22.351302+00:00",
  "startsAt":  "2026-04-24T14:15:22.293+00:00",
  "expiresAt": "2026-04-24T21:40:00+00:00",
  "type": 0
}]
```

**Frontend sync:** `TopBar` calls `GET /lockout/active/:accountId` on every connect and account switch. If `expiryMs` is in the future, `setLockout(accountId, expiryMs)` is called — so accounts locked directly on TopstepX are reflected in the UI automatically. The lockout state is stored in `lockoutSlice` (Zustand, persisted to localStorage).

**UI enforcement:** `BuySellButtons` adds `!isLockedOut(activeAccountId)` to the `canPlace` gate and a secondary guard in `handlePlace`. `LockoutButton` in the TopBar center section shows a red lock icon + countdown when locked, or an unlocked icon (hover = red tint) when not.

**Duration options:** 1 hour, 4 hours, End of session (next 6 PM ET via `getNextSessionStartMs()` in `marketHours.ts`), Custom (hours + minutes via `SpinnerInput`). Two-step UI: pick duration → confirm with exact unlock time shown. Optimistic local update before the API call.

**Irreversibility:** There is no unlock endpoint. A lockout cannot be removed — it only expires at `expiresAt`.

---

### Conditions (Conditional Orders Engine)

| Method | Path | Description |
|--------|------|-------------|
| GET | /conditions/events | Server-Sent Events (SSE) stream for real-time updates |
| GET | /conditions | List all conditions |
| GET | /conditions/:id | Get single condition |
| POST | /conditions | Create condition |
| PATCH | /conditions/:id | Update condition |
| POST | /conditions/:id/pause | Pause condition execution |
| POST | /conditions/:id/resume | Resume condition execution |
| DELETE | /conditions/:id | Delete condition |

### News (Economic Calendar)

| Method | Path | Description |
|--------|------|-------------|
| GET | /news/economic | Proxy to FXStreet API with 4-hour server-side cache |

### WebSocket / SignalR

The adapter optionally provides two realtime handlers mounted by `index.ts`:
- **HTTP negotiate**: `app.use('/hubs', adapter.realtime.negotiateMiddleware)` — proxies SignalR negotiate calls
- **WS upgrade**: `server.on('upgrade', adapter.realtime.handleUpgrade)` — proxies WebSocket connections, injecting JWT as query param

Both check if `adapter.realtime` exists before delegating — exchanges without SignalR (e.g. crypto) can omit realtime entirely.

Additionally, a separate WebSocket endpoint exists for condition tick forwarding:
- **`/ws/condition-quotes`** — receives quote ticks from the frontend (`conditionTickForwarder.ts`) and forwards them to the condition engine for real-time price monitoring. Uses a standalone `WebSocket.Server` separate from SignalR.

### Auto-Connect

Environment variables for headless/remote deployment:
```bash
# Generic (any exchange)
AUTO_CONNECT_EXCHANGE=projectx
AUTO_CONNECT_CREDENTIALS={"username":"...","apiKey":"..."}

# Legacy (ProjectX only, still supported)
TOPSTEP_USERNAME=...
TOPSTEP_PASSWORD=...
```

### ProjectX Base URLs

| Environment | REST Base URL |
|-------------|---------------|
| Default | `https://api.topstepx.com` |
| Custom | Pass `baseUrl` in connect payload or credentials |

SignalR RTC URL is derived automatically: `api.topstepx.com` → `rtc.topstepx.com`.

All REST endpoints use:
- `Content-Type: application/json`
- `Authorization: Bearer <jwt>`

---

## Error Handling

- All proxy routes return `{ success: boolean, errorCode: number, errorMessage: string | null }`
  matching the ProjectX response envelope
- The frontend `orderService` validates the `success` field via `assertSuccess()` — throws with `errorMessage` when `success === false` (gateway may return HTTP 200 with a failure payload)
- All four order methods (`placeOrder`, `cancelOrder`, `modifyOrder`, `searchOpenOrders`) check `success`
- 401 responses → trigger disconnect flow + prompt user to reconnect
- SignalR reconnects automatically with exponential backoff (built into
  `@microsoft/signalr` `withAutomaticReconnect()`)
- On user hub reconnect, `OrderPanel` re-fetches open orders and infers positions from orders + trades to recover from missed events

---

## When a broker is disconnected

**A missing login stops trading, not viewing.** OKX and Hyperliquid publish their prices, so their charts (live, demo and testnet, each with its own prices) and symbol lists work for a signed-in user with no connection, and look like any other exchange's. Only the places that need a login say so: the order panel, the bottom panel's account tabs, and the account area of the top bar. Server: `adapters/publicData.ts`; app: `publicData` in `constants/brokers.ts`.

The points below about the chart and symbol search being replaced apply to brokers whose prices need a login (TopstepX, cTrader).

- Each broker instrument follows **its own** broker's connection, not just any connection.
- Right after the app loads, nothing is called disconnected until the saved logins have been read.
- The chart says which broker is down and why, with **Reconnect**, **Connection settings** and buttons for the brokers that are connected (each opens symbol search on its list). Its candles are cleared.
- Symbol search keeps every broker network (live and demo) listed. One that isn't connected is greyed out, and picking it explains why with the same ways out.
- The order panel's entry section is locked with the same explanation and buttons. The position section stays usable. The chart's + button is hidden and greyed out in the chart settings menu.
- The top bar shows the status of the selected account's broker (the chart's broker when no account is selected). With no account selected, an exchange with public prices shows as connected and the latency is its price feed's. Other brokers' failures show in symbol search and Settings.
- Failure reasons are worded in one place (`utils/connectionError.ts`): a short title and what to do.
- Failed connections are not retried on their own: **Reconnect** (or reloading the page, for one that failed to sign in) brings them back.
- A chart whose history request fails shows **Try again**, with the raw error under "Technical details".
- The server refuses an instrument whose broker is not connected instead of sending it to another broker.

### Noticing a connection that stops working

Nothing asks the broker on a timer. Two things report a dropped connection:

- **The broker's private stream** (`adapters/shared/privateStream.ts` on the server). A stream that goes silent is dropped and retried; if the sign-in is refused or the retry fails too, the app is told. When that stream works again, the notice clears by itself (a hub or sign-in that has given up needs **Reconnect**).
  - OKX: both signed-in streams. A refused sign-in (e.g. address not allowed) is reported at once.
  - Hyperliquid: its stream has no sign-in, so only losing reach is noticed, not a revoked key.
  - TopstepX: the account hub staying down for 15 s, or closing.
  - cTrader: the host staying unreachable, a failed account sign-in, or a revoked token. A connection that dies without closing is noticed late.
- **A failed user request** (order, close, account data) that the server marks as caused by the connection. An ordinary refusal such as not enough margin is not.

The one exception is right after a page load, when the app asks once (`GET /auth/health`) whether each connection still works.

- The selected account gets a small red dot in the top bar, with a **Reconnect** button and faded figures. Dropped accounts get the same dot in the account list.
- A connection the server no longer holds (it restarted) is signed in again at the next failed request.
- A broker that can't answer, also right after a page load, keeps its accounts in the account list, marked disconnected, until its login is removed (`hooks/useKnownAccounts.ts`). The server refuses a request for such an account rather than handing it to another broker.
- Messages appear only where that broker is in use (chart, selected account, order panel). Nothing pops up for a broker you aren't on.
- A broker that is failing keeps its chart, order panel and accounts on screen, even when it is the only one.
