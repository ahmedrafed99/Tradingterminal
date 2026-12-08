# Hyperliquid Adapter

## Overview

Hyperliquid is a high-performance L1 DEX. The app trades its **perpetuals** (no spot or
builder-deployed markets yet). The adapter integrates via direct REST + WebSocket — no SignalR,
no third-party SDK.

- **Testnet REST/WS**: `https://api.hyperliquid-testnet.xyz`
- **Mainnet REST/WS**: `https://api.hyperliquid.xyz`
- **Auth**: EIP-712 per-request signing via a private key (viem)
- **Realtime**: native WebSocket multiplexed at `/ws/hl` (no SignalR negotiate)

---

## In the app

| Part | How it works |
|---|---|
| Connect | Settings → Add Connection → Hyperliquid: network (Test / Live), optional label + API wallet private key. Any number of accounts can be connected, live and testnet: each wallet is its own connection (`hyperliquid:<wallet>`, `hyperliquid-testnet:<wallet>`); signing in to the same one again replaces it. With "Remember key" the server keeps each one encrypted; it is never sent back to the browser. |
| Symbols | Symbol search → Perpetuals → Hyperliquid, sorted by 24h volume; with the testnet connected, the chip's arrow picks Live or Testnet. Without a login the Hyperliquid chip lists the view-only symbols. Each chart uses its symbol's network. |
| Order size | In coins or in money (see below). The box starts at a round size worth at least $10.50 (e.g. 0.001 BTC); smallest step = `szDecimals`. |
| SL / TP | From the panel, bracket presets and the chart. Distances are in dollars of price. One stop for the whole size. One or several targets; with several, each takes a percent of the order (set in the bracket preset, split equally if not set) and must be worth at least $10. Preset contract quantities and move-stop rules are ignored. |
| Live updates | Orders, positions, fills, balance and quotes over `/ws/hl` (testnet: `/ws/hl-testnet`). |
| Balance history | Stats dashboard → chart → Balance tab. Deposits and withdrawals (USDC in or out, incl. sends to/from other wallets) come from the exchange's ledger; the app combines them with the trades. |
| Liquidation line | A thick dashed orange-red line labelled "⚠ Liq" (white text) at the open position's liquidation price. Can't be dragged. It moves as the exchange recalculates it (checked on account events only), and is absent when the exchange reports none. |

Not supported: trailing stops (the chart's Trail button is hidden), changing leverage or margin mode
(the account's current setting applies), resizing a take profit with the chart's − / + buttons,
depth of market, spot.

---

## Ids

| What | Format |
|---|---|
| Contract (live) | `HL.<coin>` |
| Contract (testnet) | `HL.TEST.<coin>` — separate so the two price histories never share a cache. A chart whose network isn't connected asks you to connect it or pick the symbol again. |
| Order | `<coin>:<oid>`. Hyperliquid gives a modified order a new oid; the connection maps it back so the app's id stays the same. |
| Account | the main wallet address; on testnet `<address>:testnet`, since both networks use the same address |

---

## Response Shapes

Every method returns `{ success: true, ... }` with the same shapes as the other brokers (the
frontend services expect them): bars are `{ t, o, h, l, c, v }` newest first, contract search returns
`{ contracts }`, and trades carry `profitAndLoss` (`null` for an opening fill), `fees` and
`creationTimestamp`.

---

## Key Differences from ProjectX

| Aspect | ProjectX | Hyperliquid |
|--------|----------|-------------|
| Auth | API key → JWT (stored between calls) | Private key → EIP-712 signature per request |
| Realtime | SignalR dual hubs (`/hubs/market`, `/hubs/user`) | Native WebSocket at `/ws/hl` |
| IDs | Numeric, converted to string | Coin symbols (`BTC`, `ETH`) + oid (`BTC:12345`) |
| Instrument IDs | `CON.F.US.ENQ.H26` | `BTC`, `ETH`, `NVDA` |
| Market hours | CME schedule | 24/7 |
| Quantities | Integer contracts | Decimal (szDecimals from meta) |
| Market orders | Native market type | IOC limit at mid ± 5%, tightened (2%, 0.5%, 0.1%) while the exchange says the price is too far from its oracle |
| Brackets | Tick offsets relative to fill | Absolute prices, multi-TP supported |
| Tick size | From exchange metadata | From `szDecimals` — NOT from `markPx` string format |
| Price precision | Exchange-defined | Max 5 significant figures and `6 - szDecimals` decimals (integers always allowed) |
| Open orders | Single endpoint | `frontendOpenOrders` (includes trigger orders) |

---

## State Isolation

Every sub-module is a **factory function** — all mutable state lives in a closure created by
`createHyperliquidAdapter()`. Nothing is stored at module scope.

```
createHyperliquidAdapter(network)   // networks.ts: HL_LIVE or HL_TESTNET
  └── state = { privateKey, walletAddress, connected, isTestnet, apiUrl }
        ├── client (HTTP + signing), ids (contract / order ids)
        └── auth, accounts, marketData, orders, positions, trades, realtime
```

Two calls to `createHyperliquidAdapter()` produce two fully isolated adapters that cannot
share or pollute each other.

---

## File Structure

```
backend/src/adapters/hyperliquid/
├── index.ts        createHyperliquidAdapter() — the only public export
├── client.ts       HTTP client (info + exchange), EIP-712 signing, floatToWire
├── networks.ts     Live / testnet: ids, URLs, socket paths
├── auth.ts         Private key → viem account; keeps the saved login
├── ids.ts          Contract / order id formats
├── accounts.ts     balance → account list
├── assets.ts       the coin list (see Coin List below)
├── marketData.ts   metaAndAssetCtxs / candleSnapshot → Contract, Bar
├── orders.ts       place / cancel / modify / searchOpen
├── deferredTargets.ts  extra take profits, held until the entry fills
├── positions.ts    clearinghouseState → positions, close position
├── trades.ts       userFillsByTime → trades
└── realtime.ts     Browser socket at /ws/hl
```

---

## Coin List

Orders name a coin by its position in Hyperliquid's perp list and round to its size decimals.
These practically never change, so orders use a saved copy and never wait for a download.
Symbol search and market figures (prices, volume) still use data at most 5 minutes old.

The saved copy is replaced:

- on connect
- once a day
- with every download of the market figures
- when a coin isn't in it (that order waits)
- after an order is refused over the coin or its size (the order is not sent again)

A failed download keeps the old copy.

---

## Bar Intervals

1m, 3m, 5m, 15m, 30m, 1h, 2h, 4h, 8h, 12h, 1d, 3d, 1w, 1M. Other timeframes (and seconds) are
refused. Hyperliquid only serves the most recent 5,000 candles of each.

---

## Auth Flow

```
POST /auth/connect { exchange: 'hyperliquid', credentials: { privateKey: '0x...' } }   // or 'hyperliquid-testnet'
  → adapter.auth.connect()
      → privateKeyToAccount(privateKey)
      → POST /info { type: 'userRole' }   // 'agent' → use the main account; 'missing' → error
```

Use an **API (agent) wallet** key: it can trade but cannot withdraw. Queries (balance, orders,
positions, fills) run against the main account it belongs to; signing uses the agent key.

**Balance**: unified and portfolio-margin accounts (`userAbstraction`) keep USDC on the spot
side (`spotClearinghouseState`); other modes use `clearinghouseState.marginSummary.accountValue`.

No token refresh needed. Every exchange action is signed with a fresh nonce at call time.

---

## Signing

Every write action (`POST /exchange`) is signed using EIP-712:

1. `actionHash = keccak256(msgpack(action) + nonce_8bytes_bigendian + 0x00)`
2. Sign phantom agent: `{ source: 'a' (mainnet) | 'b' (testnet), connectionId: actionHash }`
3. Domain: `{ name: 'Exchange', version: '1', chainId: 1337, verifyingContract: 0x000...0 }`
4. Split signature: `{ r, s, v }` from viem's 65-byte hex output

Nonce = millisecond timestamp, strictly increasing — must be within (now − 2 days, now + 1 day).

Prices and sizes must be sent without trailing zeros (`formatPrice` / `formatSize`). HL rebuilds the
signed message from them, so `"0.00100"` fails as `User or API Wallet 0x… does not exist`.

---

## Realtime: `/ws/hl`, `/ws/hl-testnet`

Prices come over the plain path; each account's events over `?account=<account id>`.

One upstream socket per connected user (`hyperliquid/realtime.ts`); the browser side is the shared
`adapters/brokerSocket/brokerSocketAdapter.ts`.

| Upstream feed | Sent to the app as |
|---|---|
| `bbo`, `activeAssetCtx` | `GatewayQuote` |
| `trades` | `GatewayTrade` |
| `userFills` | `GatewayUserTrade` |
| `orderUpdates` | triggers an account refresh |

An account refresh reads open orders, positions and balance and sends only what changed
(`GatewayUserOrder` / `GatewayUserPosition` / `GatewayUserAccount`). A position is sent again when its
size, side, entry or liquidation price changes. It runs only when the stream reports a change or
reconnects (a failed read is retried a few times). The upstream socket is pinged every 10 seconds,
dropped when nothing comes back, and reconnects with backoff.

---

## Open Orders

`searchOpen` uses `frontendOpenOrders` (not `openOrders`). The difference:

- `openOrders` — resting limit orders only, no trigger orders
- `frontendOpenOrders` — all open orders including trigger (TP/SL) orders

The normalized order shape includes `isTrigger: boolean` and `orderType: string` (e.g.,
`"Limit"`, `"Stop Market"`, `"Take Profit Market"`) from HL's response.

---

## Bracket Orders

The app sends bracket legs as tick offsets from the entry (with the `tickSize` they were measured in);
the adapter turns them into prices from the limit price, or the current mid for a market order.
Absolute prices are accepted too.

An order that can only shrink an open position (opposite side, not larger) is sent reduce-only, so a
stop or target dragged from the chart can never flip the position.

### Up to one TP and one SL — atomic

Sent with the entry in a single `POST /exchange` using `grouping: "normalTpsl"`:

```
entry order   → [0]
TP trigger    → [1]  tpsl: "tp", isMarket: true, reduceOnly: true
SL trigger    → [2]  tpsl: "sl", isMarket: true, reduceOnly: true
```

All are created or none are. While the entry rests, the legs are listed as suspended orders
(from the entry's `children`).

> **Note**: the grouping string is `"normalTpsl"` (lowercase s). The wrong case causes HTTP 422.

### Multiple TPs (held by the server)

Hyperliquid refuses two targets sent with an order (`Unexpected number of trigger orders`). So:

1. The entry goes in with the stop (`normalTpsl`), so it is protected from the start.
2. The targets are held by the server (`deferredTargets.ts`) and listed as suspended orders
   (id `<coin>:pt-<entry oid>-<n>`). They can be moved or cancelled while they wait.
3. Every 2 seconds the server asks how the entry stands. Once filled, each target is sent as a
   reduce-only take profit (a reduce-only limit if the market is already past it). A cancelled entry
   drops them; a partly filled one gets them in proportion.

The browser can be closed. What is waiting is saved in `backend/data/hl-pending-targets.json`, and
after a restart the server reconnects saved logins to carry on (needs "Remember key"). When a target
fills, Hyperliquid shrinks the stop to what is left.

Limits: targets are only sent once the whole entry is done (filled, or cancelled after a partial
fill); an entry modified on Hyperliquid's own site looks cancelled to the server, which then drops
its targets.

Sending standalone targets while the entry rests is not an option: they stay behind if the entry
is cancelled. And a `normalTpsl` target for part of the size cancels the stop when it fills.

### Moving an entry

Hyperliquid moves only the entry. The server then moves its waiting stop and targets (held ones
included) by the same amount, so they keep their distance.

### Modifying a TP or SL

Use the standard `modify` endpoint with the TP/SL's `orderId`. The adapter reads the
existing order's `orderType` from `frontendOpenOrders` to determine whether it is a TP or SL,
then modifies it in place (`batchModify`), keeping its `tpsl` and reduce-only flags. The order gets a new ID.

```typescript
await adapter.orders.modify({
  accountId: '',
  orderId: 'BTC:51234567',   // TP order ID from searchOpen
  stopPrice: 68000,           // new trigger price
});
```

### Cancelling individual legs

Each TP and SL is a real resting order with its own ID. Cancel any leg independently:

```typescript
await adapter.orders.cancel({ accountId: '', orderId: 'BTC:51234567' });
// remaining TPs and SL are unaffected
```

---

## Verification

Run the integration test against testnet (places real testnet orders; the key's account needs funds):

Copy `backend/.env.hl-testnet.example` to `backend/.env.hl-testnet.local` (git-ignored), fill it in, then:

```bash
cd backend
npx tsx --env-file=.env.hl-testnet.local test-hl.ts
```

During heavy testnet congestion the exchange rejects cancels and non post-only orders — retry later.

| Section | Coverage |
|---------|----------|
| 1 | floatToWire + roundToSigFigs edge cases |
| 2 | Auth error handling (bad key, order without connect) |
| 3 | Auth lifecycle: connect, disconnect, reconnect |
| 4 | Accounts: balance, simulated flag |
| 5 | Market data: search, bars, availableContracts |
| 6 | Place limit order + searchOpen |
| 7 | Modify limit order (batchModify) |
| 8 | Cancel order + cancel non-existent error |
| 9 | Below-minimum order rejection |
| 10 | Invalid contract error |
| 11 | Market order (IOC at mid ± 5%) |
| 12 | Open positions after fill |
| 13 | 1 TP + 1 SL via atomic normalTpsl |
| 14 | 2 TPs + 1 SL — equal size split (targets held until the fill) |
| 15 | 2 TPs with explicit sizes |
| 16 | Modify TP trigger price |
| 17 | Cancel individual TP — other orders survive |
| 18 | Cancel SL — TPs survive |
| 19 | Trade history (userFills) |
| 20 | Adapter isolation (two independent instances) |
