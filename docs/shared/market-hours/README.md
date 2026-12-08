# Feature: Market Hours

One source: `frontend/src/utils/marketHours.ts`. Everything that needs to know whether a market is
open asks `getSchedule(contract)` or `useMarketStatus(contract)`. Don't work hours out elsewhere.

## Where hours come from

1. The instrument's own weekly sessions (`Contract.sessions`) — cTrader sends these per symbol.
2. Public, demo and backtest coins: always open.
3. Otherwise the broker's `marketHours` in `constants/brokers.ts`:

| Value | Meaning |
|---|---|
| `cme` | CME futures: Sunday 18:00 → Friday 17:00 New York, daily break 17:00–18:00, holidays |
| `always` | Never closes |

A new broker sets `marketHours`. A new kind of hours is added once, as a schedule in `marketHours.ts`.

## Not covered

cTrader holidays are not read yet: only its weekly sessions.
