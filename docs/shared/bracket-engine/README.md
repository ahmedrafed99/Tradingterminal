# Feature: Bracket Engine (Runtime)

What happens to a TopstepX bracket after the entry fills: targets are placed, the stop shrinks as they
fill, the preset's rules run and leftovers are cancelled. It runs on the **server**, so it works with
the app closed. Separate from the bracket settings UI.

**Status**: Implemented. Tested against a stand-in gateway; **not yet tried on a TopstepX account**.

---

## Native vs server-managed

The ProjectX gateway attaches SL + 1 TP to an entry atomically when "Auto OCO Brackets" is on. The
stop always goes with the entry.

| Bracket | Stop | Targets | Managed by |
|---------|------|---------|------------|
| 0-1 TP | With the entry | With the entry | Gateway (OCO) |
| 2+ TPs, or a `profitReached` rule | With the entry | Placed after the fill | Server engine |

- `buildNativeBracketParams()` / `buildNativeSLOnly()` in `frontend/src/types/bracket.ts`.
- CFD and crypto brokers don't use the engine: cTrader keeps one stop and target on the position,
  Hyperliquid has its own held targets (`backend/src/adapters/hyperliquid/deferredTargets.ts`).
  Move-stop rules are futures only.

## Files

| File | Role |
|------|------|
| `backend/src/services/bracketEngine.ts` | The engine |
| `backend/src/services/bracketStore.ts` | Active brackets in `backend/data/bracket-sessions.json` |
| `backend/src/types/bracket.ts` | What the app may send (validated), saved shape |
| `frontend/src/services/pendingBracket.ts` | Builds the plan; passes on edits made before the fill |

---

## Flow

1. The app sends `managedBracket` (config in points + tick info) with `POST /orders/place`.
2. The server arms **before** sending the entry (a fill can beat the reply), keeps that field from the
   broker and answers `bracketManaged: true`. Without that answer the app warns that targets won't be placed.
3. A leg moved or removed before the fill goes to `PUT /orders/bracket-plan`.
4. The server follows the broker's order, position and price events. One bracket per entry order.

### On entry fill

- **Stop**: the gateway's own stop is found (same contract, opposite side, stop type, entry size). If
  it isn't seen within 3 s: warning. If none went with the entry, one is placed (3 attempts).
- A stop dragged before the fill is corrected after it (the gateway ignores edits to Suspended legs).
- **Targets**: limit orders placed together, nearest first (2 attempts each). Sizes are scaled to the
  entry size and never add up to more than it.
- An unknown fill price is looked up in trades; if still unknown, no targets are placed (warning).

### Afterwards

| Event | Action |
|-------|--------|
| Target fills | Stop resized to what's left; matching `tpFilled` rules run |
| Profit level reached | Matching `profitReached` rule runs, once |
| Stop fills | Remaining targets cancelled |
| Position closed | That bracket's stop and targets cancelled |
| Entry cancelled | Bracket dropped (also if partly filled) |
| Target resized or cancelled on the chart | Picked up from the broker's events |

Rules: `moveSLToBreakeven`, `moveSLToPrice`, `moveSLToTP`, `customOffset`, `cancelRemainingTPs`.

## Catching up

After a server restart (saved TopstepX logins are signed in again), a new sign-in or a dropped
connection, the engine reads open orders, trades and positions. It cancels a stop only when the trades
show the position was closed, and does nothing (retrying) if the broker can't be read.

## Warnings

Sent to the app as toasts; kept until the app is next opened (lost if the server restarts first).

## Copy trading

Each follower's order carries the same plan plus `follows` (the main entry id), and is managed on its
own fill price. Moving, resizing or cancelling a target on the main account in the app, or editing a
leg before the fill, is repeated on the followers.

## Limits

- Conditional orders with 2+ targets still send only the stop.
- If TopstepX signs the server out, nothing is managed until it signs in again.
- A single dragged target is still corrected by the app (`OrderPanel.tsx`), so that needs it open.

## Tests

`backend/src/__tests__/topstep/brackets.test.ts` (the engine, against a stand-in gateway) and
`frontend/src/__tests__/topstep/pendingBracket.test.ts` (the app's side).
