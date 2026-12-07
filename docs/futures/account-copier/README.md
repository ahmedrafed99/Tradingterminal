# Account Copier (Copy Trading)

Mirrors trades from a **master account** to a chosen **follower account**. Intercepts `orderService` calls; brackets with several targets are copied through the server's [bracket engine](../../shared/bracket-engine/README.md).

---

## How It Works

```
User clicks Buy/Sell
    │
    ▼
placeOrderWithBrackets()        ← adds the bracket plan
    │
    ▼
orderService.placeOrder(master) ← copyTracker intercepts here
    │                                │
    ▼                                ▼
Exchange places master order     Exchange places follower order
    │                                │ (same params, different accountId)
    ▼                                ▼
master orderId                   follower orderId
    │                                │
    └── copyTracker.orderMap tracks the mapping ──┘

... server places the targets for master and follower, each on its own fill
... user drags SL (via orderService.modifyOrder) → also copied
... user cancels (via orderService.cancelOrder) → also copied
```

Every `orderService.placeOrder`, `cancelOrder`, and `modifyOrder` call is intercepted. If the call is for the master account, the same action fires on the follower. The follower's order carries the same bracket plan, linked to the master entry; the server repeats master target moves, resizes and cancels on it.

---

## What Gets Copied

Everything that goes through `orderService`:

| Action | Source | Copied? |
|---|---|---|
| Market/limit entry order | BuySellButtons → placeOrderWithBrackets | Yes |
| Native brackets (SL/TP on entry) | Passed as `stopLossBracket`/`takeProfitBracket` params | Yes (gateway creates them on follower) |
| Targets placed after fill | Server, from the plan on each order | Yes |
| SL/TP drag (modify) | useOrderDrag → orderService.modifyOrder | Yes |
| Order cancel (chart X or tab) | orderService.cancelOrder | Yes |
| Position close button | PositionDisplay → orderService.placeOrder (market) | Yes |
| Stop resize and move-stop rules | Server, for each account's own bracket | Yes |

---

## Order Mapping

In-memory `Map` inside `copyTracker.ts`:

```
masterOrderId → Map<followerAccountId, followerOrderId>
```

- Built when follower order placement succeeds (response contains orderId)
- Used to find the follower's order when the master order is modified or cancelled
- `followerPlacedIds` Set prevents infinite loops (don't re-replicate follower orders)
- Lost on page refresh — existing follower orders continue independently

---

## Configuration

Three fields in `layoutSlice` (persisted to localStorage via Zustand):

```typescript
copyEnabled: boolean;
copyMasterAccountId: string | null;
copyFollowerIds: string[];        // currently supports one follower
```

`copyTracker.ts` auto-syncs from the store via `useStore.subscribe()`.

---

## UI

### Settings Modal — "Copy Trading" Tab

```
┌──────────────────────────────────────────┐
│  MASTER ACCOUNT                          │
│  ┌────────────────────────────────┐      │
│  │ Account A (50K Challenge)   ▼  │      │
│  └────────────────────────────────┘      │
│  Trades on this account will be copied.  │
│                                          │
│  FOLLOWER ACCOUNT                        │
│  ┌────────────────────────────────┐      │
│  │ Account B (Funded)          ▼  │      │
│  └────────────────────────────────┘      │
│  This account will mirror the master.    │
│                                          │
│  STATUS              [ On/Off toggle ]   │
│  Active                                  │
└──────────────────────────────────────────┘
```

- Master dropdown: pick source account
- Follower dropdown: pick destination (excludes master)
- Toggle: enable/disable. Disabled when < 2 accounts or no follower selected.

### Account Selector — Role Tags

When copy trading is enabled, the TopBar account selector shows role tags next to each account name:

```
[ Practice - 69386272  Master ▼ ]     ← active account button

┌───────────────────────────────────────────┐
│  Practice - 69386272          Master      │  ← blue (--color-role-master)
│  50K Trading Combine - 21231895  Follower 🢂│  ← green (--color-role-follower) + arrow icon
│  Account C                                │  ← no tag (not in copy config)
└───────────────────────────────────────────┘
```

- Tags are `text-xs` with `font-semibold`, capitalized ("Master" / "Follower"), appear only when copy trading is enabled
- **Master** color: `--color-role-master` (#3c9cef — VS Code blue)
- **Follower** color: `--color-role-follower` (#5cb270 — calm green) with a forward-arrow icon
- Dropdown uses CSS grid with `subgrid` so role badges align vertically across all rows
- Role tags do NOT blur with privacy mode — only the account ID portion is blurred
- Visible in both the active account button and the dropdown

---

## Files

### New
| File | Purpose |
|---|---|
| `frontend/src/services/copyTracker.ts` | Core copy logic — order mapping, intercept functions, store sync |
| `frontend/src/components/settings/CopyTradingTab.tsx` | Settings tab with master/follower dropdowns + toggle |

### Modified
| File | Change |
|---|---|
| `frontend/src/services/orderService.ts` | Added `copyTracker.onPlaceOrder/onCancelOrder/onModifyOrder` after each API call |
| `frontend/src/store/slices/layoutSlice.ts` | Added `copyEnabled`, `copyMasterAccountId`, `copyFollowerIds` + setters |
| `frontend/src/store/useStore.ts` | Added copy fields to `partialize` for persistence |
| `frontend/src/components/SettingsModal.tsx` | Added "Copy Trading" tab |
| `frontend/src/components/TopBar.tsx` | Added MASTER/FOLLOWER role tags in account selector |

Server side: `bracketEngine.mirror()` in `backend/src/services/bracketEngine.ts`.

---

## Edge Cases

| Scenario | Behavior |
|---|---|
| Follower order fails (locked, margin) | Toast warning shown, master unaffected |
| Follower cancels a copied order | No replication (follower's accountId, not master's). Master's next modify on that order fails silently on follower |
| Master forces changes | Always replicated — master accountId triggers intercept |
| Page refresh | `orderMap` lost. Existing follower orders remain. New master actions create new copies |
| Copy disabled mid-session | `orderMap` cleared. Existing orders on both accounts remain independently |
| Native brackets (SL/TP) | Kept on follower entry — gateway manages them. Server-placed targets are kept in step by the server |
