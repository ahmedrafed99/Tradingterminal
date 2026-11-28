# Feature: Layout Templates

Save the whole chart area under a name and switch between saved layouts. For example: "NQ / MNQ" with two charts, NQ on 1m and MNQ on 15m, each with its own depth and footprint settings.

**Status**: Implemented

**Signed-in accounts only** (not in the demo build). Guests don't see the layout menu and nothing is saved for them. Gate: `useLayoutTemplatesAvailable` / `layoutTemplatesAvailable(state)` in `frontend/src/hooks/useLayoutTemplatesAvailable.ts`. Every `/layouts` route, share links included, requires a session.

---

## UI

- **Layout menu button**: in the chart toolbar, just left of the layout picker. It shows the current layout's name, with a blue dot when there are unsaved changes.
- **Menu**:
  | Item | Effect |
  |---|---|
  | Save layout (Ctrl+S) | Saves the charts into the current layout. With no current layout, asks for a name. |
  | Autosave | Saves automatically 1.5s after the charts change. Off by default. |
  | Share layout | Creates a read-only link and copies it. A link box slides in under the toggle with a Copy button ("Copied ✓" confirms in place; no toast). Turning it off hides the box and makes the link stop working. |
  | Update shared copy | Shown while shared. The link is a frozen copy: editing the layout doesn't change it until you click this ("Updated ✓" shows next to it). |
  | Make a copy… | Saves what's on screen as a new layout and switches to it. |
  | Rename… | Renames the current layout. |
  | Download chart data | One CSV per chart on screen (time, open, high, low, close, volume), from the bars already loaded. |
  | Create new layout… | A single chart on the selected chart's instrument and timeframe. |
  | Recently used | The 5 most recently opened layouts, each with its charts' instruments and timeframes. |
  | Open layout… (.) | Every layout: search, open, star (opens on startup), rename, delete. |
- **Unsaved changes**: switching layouts with unsaved changes asks Save / Don't save / Cancel. With autosave on, it saves without asking.
- **Shortcuts**: Ctrl+S and "." can be changed in Settings → Shortcuts (Layouts).
- **Shared links** (`?layout=<token>`): the app asks **View** (shows it without saving) or **Make a copy** (saves it as your own layout). A guest opening a link is asked to sign in first; the token waits in sessionStorage and the prompt appears after sign-in. Futures charts stay empty for a viewer without a broker connection.

## What a layout holds

- The layout shape (1–16 charts) and divider sizes.
- Each chart's full settings: instrument, timeframe, market depth, footprint, and any per-chart indicator added to `ChartPane` later (they're included automatically).
- Sync toggles (symbol / interval / crosshair / time).
- Chart appearance (`chartSettings`: bar colors, background, header).

What it doesn't hold: drawings (they belong to the instrument), the order panel link, and the selected chart.

**Continuous futures**: futures are re-resolved to the current front month whenever a layout opens. A layout saved on MNQZ25 opens MNQH26 after the roll, and the layout updates itself.

---

## How it works

### Snapshot: `frontend/src/layoutTemplates/snapshot.ts`
- `LayoutSnapshot = { layoutId, chartPanes, splitSizes, layoutSync, chartSettings }`.
- `captureSnapshot(state)` / `normalizeSnapshot(raw)` fill defaults and pad or trim the panes to the layout's chart count.
- `TEMPLATE_SCHEMA_VERSION` is stored with every template and share link. **When the snapshot shape changes**, bump it and add a step to `upgradeSnapshot(raw, version)`. Old templates and links keep loading. Newer-version snapshots are read leniently.
- `snapshotsEqual` compares contracts by id only, so a refreshed contract object doesn't count as a change.
- `resolveFrontMonths(panes)`: broker futures (not view-only, not crypto) get `searchContracts(root)` → the `activeContract` with the same root (`CON.F.US.MNQ.Z25` → `MNQ`).

### Actions: `frontend/src/layoutTemplates/templateActions.ts`
All changes go through here: the store is updated, then the account (fire-and-forget PUT; a failure shows a toast). `openTemplate`, `saveActiveTemplate`, `saveAsNewTemplate`, `createBlankTemplate`, `renameTemplate`, `deleteTemplate`, `shareTemplate` / `unshareTemplate`, `viewSharedSnapshot` / `copySharedSnapshot`.

### Store: `frontend/src/store/slices/layoutTemplatesSlice.ts`
`layoutTemplates`, `layoutTemplatesOwner` (user id, or null for a guest), `activeLayoutTemplateId`, `defaultLayoutTemplateId`, `layoutAutosave`, `layoutTemplatesLoaded` (runtime).
- The list is cached in browser storage per account (`layoutTemplatesOwner`). It is **not** part of the one-block settings document.
- The active/default ids and autosave go through `useSettingsSync` like other preferences.

### Sync: `frontend/src/hooks/useLayoutTemplatesSync.ts`
- Signed in: `GET /layouts` is the source of truth. Guests: nothing loads, and autosave is off.
- **First run**: with no templates, the current charts are saved as "Layout 1", so existing users keep their setup. Skipped if loading from the server failed, to avoid duplicates.
- Startup: opens the default (starred) layout, if any.
- Autosave subscriber; refetches on tab refocus to pick up other devices' changes.

### Backend: `backend/src/routes/layoutRoutes.ts`, tables in `backend/src/identity/db.ts`
- `layout_templates`: one row per template (`id` generated by the client, `data` = snapshot JSON, `schema_version`). Saving one template never touches another, so two devices don't overwrite each other.
- `shared_layouts`: frozen copy per shared template (`token`, unique `template_id`).
- Routes: `GET /layouts`, `PUT /layouts/:id` (upsert, owner-checked), `DELETE /layouts/:id`, `POST|DELETE /layouts/:id/share`, `GET /layouts/shared/:token` (any signed-in user).
- The tables are created with `CREATE TABLE IF NOT EXISTS` on startup. Nothing existing is altered, and the SQL is plain enough to move to Postgres.

### UI: `frontend/src/components/layoutTemplates/`
`LayoutTemplatesMenu` (button, menu, shortcuts), `ShareLinkRow` (inline share link + Copy, `useFlash` for in-place confirmations), `OpenLayoutModal`, `shared/NameModal` (name prompt, also used by watchlists), `UnsavedChangesModal`, `SharedLayoutPrompt` (mounted in `App.tsx`). CSV export: `layoutTemplates/downloadChartData.ts` (reads `sharedBarsCache`).
