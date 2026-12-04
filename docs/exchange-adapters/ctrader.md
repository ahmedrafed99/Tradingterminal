# cTrader Adapter

One integration through the **cTrader Open API** reaches every cTrader broker (Pepperstone, IC Markets, BlackBull…), live and demo.

## Status

| Part | State |
|---|---|
| Log in, saved login, account list, balances | Verified against a demo account |
| Symbol search, bars, live prices (EURUSD, USDJPY, XAUUSD) | Verified against a demo account |
| Open position with its stop and target | Verified against a demo account (market buy with both) |
| Pending orders, trade history | Requests succeed; not yet seen with data |
| Placing limit / stop orders | Checked offline with a fake connection, not yet verified live |
| Turning trailing on for a position's stop; the trailed stop following the price | Verified against a demo account |
| Turning trailing off, moving the stop / target | Verified against a demo account |
| Cancelling the stop / target | Checked offline with a fake connection, not yet verified live |

`backend/src/adapters/ctrader/protocol.ts` holds every message id and enum, checked against Spotware's `openapi-proto-messages` repository.

cTrader limits history requests to 5 per second and other requests to 50; `client.ts` spaces them out.

## Setup

1. Register an Open API application at <https://openapi.ctrader.com> and wait for it to be activated.
2. Add each redirect URL to the application: `http://localhost:5173/auth/ctrader/callback` for local work, plus the production one.
3. In `backend/.env` set `CTRADER_CLIENT_ID`, `CTRADER_CLIENT_SECRET` and, if the default is wrong, `CTRADER_REDIRECT_URI`.

The app credentials belong to the app owner. Users only press **Settings → Add Connection → cTrader → Log in with cTrader**.

## Login

1. `GET /auth/ctrader/login-url` → the browser goes to cTrader's approval page.
2. cTrader returns to `/auth/ctrader/callback?code=…` (`components/CTraderCallback.tsx`). The Vite proxy lets this one `/auth` path through to the app.
3. `POST /auth/connect { exchange: 'ctrader', credentials: { code } }`.
4. The server saves the refresh token, encrypted, in the user's saved logins (`services/credentialStore.ts`, `secrets` field). It is never sent to the browser. cTrader replaces the token on each refresh and the saved copy follows (`auth.onLoginChange`).
5. Reconnect: `POST /auth/connect { exchange: 'ctrader' }` with no credentials.

## Ids and units

- Contract id: `CT.<accountId>.<symbolId>`. Symbol ids differ per broker, so the account is part of the id.
- Order size is in lots (wire volume = lots × lot size). Prices on the wire are scaled by 1e5.
- Tick value = tick size × units per lot, converted to the account currency through a direct currency pair. With no direct pair it is 0, so P&L for that symbol shows 0.
- An order is rejected if the symbol belongs to a different cTrader account from the selected one.
- Each account reports its `currency` (the deposit asset's name); `frontend/src/utils/money.ts` shows that sign for balance and P&L. Other brokers report none and show `$`.

## Symbol logos

Brokers send no logos, so `shared/InstrumentLogo` builds one from the symbol name (`utils/instrumentLogo.ts`):

- Forex: the two currencies' flags (`circle-flags` package).
- Metals, stock indices, oil and gas: drawn badges, defined in `constants/instrumentLogos.ts`.
- Crypto: the coin's logo.
- Anything else (e.g. stocks): a coloured two-letter badge.

## Pips

A cTrader contract carries `pipSize` (from the symbol's `pipPosition`). The order panel's spread badge and a trailing stop's offset show in pips through `frontend/src/utils/pips.ts`; instruments without `pipSize` keep their price format. cTrader doesn't report a trailing distance, so for a stop already trailing when the app loads, the offset is estimated once from the current price.

## Order size and protection

- A cTrader contract carries `quantityUnit: 'lots'` with the symbol's `minQuantity`, `quantityStep`, `maxQuantity`, `unitsPerLot` and `unitName`. `frontend/src/utils/sizing.ts` turns these into the order panel's "Lots" box, quick sizes and chart quick-order steps.
- A size never carries over between futures and lots, or between two lot symbols: it resets to the minimum.
- Sizes below the minimum or above the maximum are refused, never adjusted.
- One stop loss and one take profit per order, sent as distances from the entry (`relativeStopLoss` / `relativeTakeProfit`), so they also apply to market orders. Extra targets and move-stop rules in a bracket preset are ignored, and preset sizes don't change the lot size.
- Market orders wait for the fill, so a rejection that follows "accepted" (e.g. not enough money) is shown as an error.

## Stop and target of an open position

cTrader keeps them on the position. `ctrader/protection.ts` presents them to the app as orders, so the chart draws and edits them like any other:

| App order id | Meaning |
|---|---|
| `SL.<positionId>` | stop loss |
| `TSL.<positionId>` | stop loss while trailing |
| `TP.<positionId>` | take profit |

- Moving or cancelling one amends the position (`ProtoOAAmendPositionSLTPReq`). Both legs are sent every time, so the unchanged one is kept.
- The Trail button places the other kind and cancels the old id. The id differs between the two so that cancel leaves the new stop alone.
- A stop or limit that would exactly close an open position (opposite side, same size, that leg empty) is attached to the position instead of being sent as an order, which on a hedging account would open an opposite position.
- cTrader trails the stop itself; `ProtoOATrailingSLChangedEvent` refreshes the line.
- cTrader's own combined stop/target order (type 4) is skipped.

## Realtime

Native WebSocket at `/ws/ct` (backend `ctrader/realtime.ts`, frontend `adapters/brokerSocket/brokerSocketAdapter.ts`, shared with Hyperliquid). `adapters/compositeAdapter.ts` routes by contract id. No depth, balance or trade streams yet.

## Still to do

### Not built

- Several take profits, and move-stop rules, from a bracket preset.
- Showing or editing the stop loss / take profit of a pending (not yet filled) order.
- Several positions on one symbol (hedging accounts) are not shown separately.
- Trailing stop orders on their own (only a position's stop can trail), and the conditions server.
- Depth of market (volume profile and footprint features that need it).
- Market hours: cTrader symbols are treated as always open.
- Trading fees in the trade list are shown as commissions only.

### Not yet verified against cTrader

- Placing limit / stop orders, cancelling a position's stop / target, closing a position.
- Pending orders and trade history with data in them.
- Live (non-demo) accounts.

### Known display issues

- Prices show two decimals in the order panel's position box and in the Orders / Positions tabs (EURUSD reads 1.08).
- The bracket summary labels sizes `ct` instead of lots.
- P&L in points mode uses two-decimal price differences, not pips.
- Open P&L differs slightly from cTrader's net figure (probably fees; unconfirmed).
- After a reload, a trailing stop's offset is an estimate (see Pips).

### Before release

- Set the production redirect URL on the Open API application and in `backend/.env`.
- `services/__tests__/bracketEngine.test.ts` has 2 failing tests and 1 unhandled error; cause not checked.
