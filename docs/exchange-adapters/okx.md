# OKX adapter

Perpetuals (USDT / USDC, linear) on OKX, live or demo. Order handling verified on a demo account
(`tools/okx-demo-check.ts`); a stop or target actually triggering, and live, are not yet verified.
Spot, dated futures and options are not built.

Code: `backend/src/adapters/okx/`. App side: `constants/brokers.ts`, `utils/okx.ts`.

## Connecting

Settings → Data Feed → Add Connection → OKX. Choose **Demo** or **Live** and enter the API key,
secret key and passphrase. A demo key is created inside OKX's Demo trading. Give the key Read and
Trade, never Withdraw. If the key has trusted IPs, they must include the server's.

Demo and live are separate connections with their own symbols (demo prices differ from live).
Several accounts can be connected at once.

OKX has three regions (global, Europe, US) with their own servers. The server finds the key's
region at sign-in and remembers it.

## What an account may do

Asked from OKX, never from a country list (`restrictions.ts`). When trading is not possible the
reason is shown on the connection in Settings and under the Buy / Sell buttons, which are disabled:

| Found | Reason shown |
|---|---|
| Key without Trade permission | The key can only read |
| Account in Spot mode | Switch the account mode to Futures |
| Long/Short position mode | Switch to One-way (net) |
| No perpetuals offered | Not available to this account (region) |

Rechecked every 30 seconds, so a change on OKX needs no reconnect.

## Balance

The account total OKX shows (every coin, in dollars), with open P&L taken out because the app shows
it separately. In Futures account mode only the USDT / USDC part can back perpetuals, and the total
moves with the prices of the other coins held.

## Orders

- Size is entered in coins; the server converts to OKX contracts.
- Cross margin. Leverage is whatever is set on OKX.
- Stop and targets travel with the entry. Several targets are supported on market and limit
  entries; a stop entry takes one.
- Moving an unfilled entry moves its stop and targets with it.
- No trailing stops.

## Limits

- Trade history goes back three months.
- No deposit / withdrawal history in the balance view.
- Account lockouts are enforced by the server, as for Hyperliquid.

## Live data

Browser socket `/ws/okx` (demo `/ws/okx-demo`). Account events from OKX trigger a re-read of
orders, positions and balance, and the differences are sent on (`adapters/shared/accountChanges.ts`).
