# Exchange Adapter Architecture

## Overview

The trading terminal supports multiple exchanges through an **adapter pattern**. Both the backend and frontend define exchange-agnostic interfaces; each exchange provides its own implementation. Routes and UI components never reference exchange-specific code directly — they call the adapter layer, which dispatches to whichever exchange is active.

---

## Backend Adapter Pattern

### Interface (`backend/src/adapters/types.ts`)

Every exchange implements `ExchangeAdapter`:

```ts
interface ExchangeAdapter {
  readonly name: string;           // 'projectx' | 'hyperliquid'
  readonly auth: ExchangeAuth;     // connect, disconnect, isConnected, getStatus
  readonly accounts: ExchangeAccounts;   // list()
  readonly marketData: ExchangeMarketData; // retrieveBars, searchContracts, etc.
  readonly orders: ExchangeOrders;       // place, cancel, modify, searchOpen
  readonly positions: ExchangePositions; // searchOpen
  readonly trades: ExchangeTrades;       // search
  readonly realtime?: ExchangeRealtime;  // SignalR or WebSocket proxy
}
```

### Registry (`backend/src/adapters/registry.ts`)

Stores connected adapters by ID. Supports multiple simultaneous connections:

- `setAdapter(exchangeId, adapter)` — register after successful auth
- `getAdapter(exchangeId?)` — retrieve by ID, or the default
- `setDefaultExchangeId(id)` / `getDefaultExchangeId()`
- `listConnected()` — all active exchange IDs

Routes pick the adapter by account id, then explicit `exchange`, then contract id (`ownsContract`, for brokers with their own id format), then the user's default (`middleware/withConnection.ts`).

The brokers offered in Settings and symbol search are listed in `frontend/src/constants/brokers.ts`.

### Order Placement Contract (`PlaceOrderParams`)

`ExchangeOrders.place()` accepts a typed `PlaceOrderParams` (defined in `adapters/types.ts`):

```ts
interface PlaceOrderParams {
  accountId: string;
  contractId: string;
  type: OrderType;
  side: OrderSide;
  size: number;
  limitPrice?: number;
  stopPrice?: number;
  stopLossBracket?: BracketParam;
  takeProfitBrackets?: BracketParam[];  // always an array; adapters convert to exchange format
}

type BracketParam =
  | { ticks: number; type: number }    // ProjectX — tick offsets from entry
  | { price: number; size?: number };  // absolute price
```

**Adapter responsibility:** each adapter must convert `takeProfitBrackets` (array) to its gateway's native format at the adapter boundary:

- **ProjectX**: gateway expects singular `takeProfitBracket` (object) — adapter takes `[0]`
- **Hyperliquid**: takes tick offsets or prices, turns them into trigger orders (see [hyperliquid.md](hyperliquid.md))

> **Regression rule:** when adding a new exchange or renaming bracket fields in `PlaceOrderParams`, update the Zod schema in `orderRoutes.ts` and the frontend `PlaceOrderParams` in `orderService.ts` in the same commit. The `validateBody` middleware logs a warning when it strips unknown fields — that warning is a signal that the frontend and backend schemas have diverged.

### Factory (`backend/src/adapters/factory.ts`)

Maps exchange names to factory functions:

```ts
const factories = {
  projectx: createProjectXAdapter,
  hyperliquid: createHyperliquidAdapter,
};
```

`createAdapter(exchange)` instantiates the right adapter.

### Realtime Mode

`ExchangeRealtime` currently supports the **SignalR proxy** pattern only:

```ts
interface ExchangeRealtime {
  negotiateMiddleware: (req: Request, res: Response, next: NextFunction) => void;
  handleUpgrade: (req: IncomingMessage, socket: Duplex, head: Buffer) => void;
}
```

cTrader and Hyperliquid use their own native WebSocket (`/ws/ct`, `/ws/hl`): the server translates the exchange's feed, and the browser side is the shared `adapters/brokerSocket/brokerSocketAdapter.ts`.

---

## Frontend Adapter Pattern

### Interface (`frontend/src/adapters/types.ts`)

Every exchange implements `RealtimeAdapter`:

```ts
interface RealtimeAdapter {
  connect(): Promise<void>;
  disconnect(): Promise<void>;
  isConnected(): boolean;
  subscribeQuotes(contractId: string): void;
  unsubscribeQuotes(contractId: string): void;
  subscribeDepth(contractId: string): void;
  unsubscribeDepth(contractId: string): void;
  subscribeUserEvents(accountId: string): void;
  onQuote(handler): void;       // + off variants for all
  onDepth(handler): void;
  onOrder(handler): void;
  onPosition(handler): void;
  onAccount(handler): void;
  onTrade(handler): void;
  ping(): Promise<number>;
}
```

### Canonical Types

All adapters normalize data into exchange-agnostic shapes:

- `Quote` — last price, bid/ask, change, volume
- `DepthEntry` — price, volume, type (bid/ask)
- `RealtimeOrder` — id, status, type, side, size, prices
- `RealtimePosition` — id, contractId, size, averagePrice
- `RealtimeAccount` — id, balance, canTrade
- `RealtimeTrade` — id, price, side, size, fees

### Registry + Service

- `frontend/src/adapters/registry.ts` — `get/setRealtimeAdapter()`, `clearRealtimeAdapter()`
- `frontend/src/services/realtimeService.ts` — delegating facade; all consumers import this, never the adapter directly

Brokers run side by side: `adapters/compositeAdapter.ts` routes by contract id and account. A broker's id prefix and traits are declared in `frontend/src/constants/brokers.ts`.

---

## Exchange Metadata (planned)

`exchangeMeta.ts` does not exist yet — it is part of the Hyperliquid re-integration plan. When added, each exchange will declare metadata used by the UI:

```ts
interface ExchangeMeta {
  id: string;
  displayName: string;
  category: 'futures' | 'crypto';
  is24h: boolean;
  defaultSymbol: string;
  quantityType: 'integer' | 'decimal';
  currencySymbol: string;
  credentialFields: { key: string; label: string; type: string }[];
  instrumentCategories: Record<string, {
    defaultFilter: string | null;
    filters: string[];
  }>;
}
```

This will drive:
- Which instrument selector categories are enabled
- Sub-filter tabs within each category
- Credential form fields in Settings
- Market hours behavior (24/7 vs scheduled)
- Currency symbol and quantity type in the order panel

---

## Adding a New Exchange

1. **Create adapter folder**: `backend/src/adapters/<exchange>/`
2. **Implement all sub-interfaces**: auth, accounts, marketData, orders, positions, trades, realtime
3. **Create factory function**: `create<Exchange>Adapter()` in `index.ts`
4. **Register in factory**: Add to `factories` map in `backend/src/adapters/factory.ts`
5. **Add exchange metadata**: Register in `exchangeMeta.ts`
6. **Create frontend adapter**: `frontend/src/adapters/<exchange>/realtimeAdapter.ts` implementing `RealtimeAdapter`
7. **Register in `switchAdapter()`**: Add case in `realtimeService.ts`
8. **Document**: Add `docs/crypto/<exchange>/README.md` (or `docs/futures/` if applicable)

---

## Current Exchanges

| Exchange | Status | Category | Realtime Mode | Auth Method |
|----------|--------|----------|--------------|-------------|
| [ProjectX](projectx.md) | ✅ Live | Futures | SignalR proxy | API key + username → JWT |
| [cTrader](ctrader.md) | 🔄 Built, login verified, trading not yet verified | CFD (all cTrader brokers) | Native WebSocket `/ws/ct` | OAuth "Log in with cTrader" |
| [Hyperliquid](hyperliquid.md) | 🔄 Built; trading not yet verified with a funded key | Crypto perpetuals | Native WebSocket `/ws/hl` | API wallet key → EIP-712 signing |
| [OKX](okx.md) | 🔄 Verified on demo; live not yet tried | Crypto perpetuals | Native WebSocket `/ws/okx` | API key + secret + passphrase |
| Binance, Bybit, OKX, Coinbase, Kraken, Hyperliquid (public data) | ✅ View-only | Crypto | Public WebSocket from the browser | None — see [view-only-exchanges](../shared/view-only-exchanges/README.md) |

> View-only exchanges do **not** use the `ExchangeAdapter` pattern above: they are `PublicProvider`s
> (`backend/src/publicMarket/`) with no auth, orders, positions or trades.
