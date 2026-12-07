# Tests

## Running

```bash
cd frontend && npm test     # app
cd backend  && npm test     # server
```

On Windows, "no tests" for every file means the terminal's path starts with a lowercase `c:`; change
to the folder again with `C:`.

They also run by themselves:

- **Before every commit.** A failure blocks the commit. Once per clone: `sh tools/install-git-hooks.sh`.
  The tests see the files as they are on disk, including edits not part of the commit.
- **On GitHub after every push** (`.github/workflows/tests.yml`), as a backup.

## TopstepX protection rules

TopstepX can't be tried live without an account. Its last known-good version is commit `184d850`
(2026-06-16), and these rules keep it behaving that way.

| # | Rule | Tests |
|---|------|-------|
| 1 | Market, limit, stop, modify and cancel send exactly what they did | `frontend …/topstep/orders`, `backend …/topstep/orders`, `…/conditions` |
| 2 | Sizes are whole contracts, never coins, lots or money | `frontend …/topstep/orders` |
| 3 | The stop goes with the entry. Several targets are placed after the fill, the stop shrinks as they fill, leftovers are cancelled | `backend …/topstep/brackets`, `frontend …/topstep/orders`, `…/topstep/pendingBracket` |
| 4 | Profit and loss, tick values and price rounding give the same numbers | `frontend …/topstep/orders` |
| 5 | Prices, orders, positions and fills reach the right account and user | `…/topstep/liveUpdates` (both sides) |
| 6 | Timeframes load the correct candles | `backend …/topstep/history` |
| 7 | A change for one broker never alters another's behaviour | `frontend …/topstep/liveUpdates`, `backend …/topstep/separation` |

Full paths: `frontend/src/__tests__/topstep/` and `backend/src/__tests__/topstep/`.

## Working rules

- A failing test is never edited or skipped just to make it pass. Explain what changed in plain words;
  the owner decides whether it was intended.
- Every bug fix gets a test.
- Every new broker passes the same checks.

## Not covered

- Changes on TopstepX's side, or whether a real order goes through. Tests answer with stand-in replies.
  With an account again: run a short live checklist and record real replies to use here.
- Clicking and dragging on screen.
