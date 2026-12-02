# Feature: Analyses (separate analyses per instrument, each shareable)

**Status**: Phase 1 (private analyses) built and tested. Phase 2 (sharing and live editing) built; the server rules pass an automated test, but it hasn't been tried in the browser yet. Phases 3–4 planned.

**In one line:** you can keep several separate analyses of one instrument, and any of them can be shared with other people to view or edit together, live.

---

## 1. The concept

An **analysis** = one instrument + its own drawings + who can see it.

```
NQ
├── Default        ← your normal drawings (today's drawings move here)
├── Bear case      ← private, only you
└── Team           ← shared with Sara and John
```

- **Private analysis:** only you. Use it to keep different ideas apart.
- **Shared analysis:** the same thing with people added. Nothing is copied: everyone works on the same analysis, like a Google Doc.
- A chart shows **one analysis at a time**. Each chart in a layout can show a different one, for example Default on the left and Bear case on the right.
- Your **Default** analysis stays private unless you share it on purpose.

### Shared vs personal

| Part of the analysis (everyone sees it) | Personal (never synced) |
|---|---|
| Drawings, their style and text | Timeframe, zoom and scroll |
| Who made each drawing | Indicators, depth, footprint |
| Name, instrument, members and roles | Layouts, chart colors |
| | Which people's drawings you've hidden |

### Use cases it covers

1. **Different ideas on one instrument:** private analyses ("Scalp", "Swing", "Bear case").
2. **Mentor → students:** the mentor shares an analysis and students view it live.
3. **Trading partners:** a shared analysis where everyone draws. Toggle each person's drawings on or off.
4. **Signal provider → followers:** "Anyone with the link" as Viewer.
5. **Review:** a student shares their analysis and the mentor marks it up. The mentor's drawings are in their own color.

A one-off "look at this" is already covered by layout share links and screenshots.

---

## 2. UI

### Right sidebar: "Analyses" panel
A new button in the right rail under Alerts. The panel follows the **selected chart**, the same way Alerts does.

```
┌──────────────────────────────┐
│ Analyses              + New  │
│ [NQ] [All] [Shared]          │  ← this instrument / everything / shared only
│ MINE                         │
│   Default    Private         │
│   Bear case  Private         │
│ ▌ Team       3 people ●●●    │  ← highlighted = on the selected chart
│ SHARED WITH ME               │
│   BTC levels  by Sara        │
│ ──────────────────────────── │
│ ON SELECTED CHART: NQ TEAM   │
│ ● You   Owner   [show]       │  ← show/hide each person's drawings
│ ● Sara  Editor  [show]       │
│ [Share…] [Rename] [Delete]   │
└──────────────────────────────┘
```

- **Click an analysis** to open it on the selected chart.
- **+ New** creates a private analysis for the selected chart's instrument and opens it there.
- **Delete** is not available for Default. It asks for confirmation and states how many drawings will be removed.
- **Rename** and **Share** are available to the Owner. Editors can rename too.

### Chart label
Each chart's header shows a small label with the Analyses icon and the analysis name (its border appears only on hover), and colored dots when it's shared: `NQ · 5m  [👥 Team ●●●]`. This shows at a glance which analysis you're drawing in. Clicking it opens the Analyses panel; if the panel is already open for that chart, it glows orange briefly instead.

### Share window
- **Add people by email**, with a role (Editor or Viewer).
- **Member list**, where the Owner can change a role or remove someone.
- **Editors can change:** (•) Everyone's drawings, which is the default; ( ) Only their own, which applies to the Owner too.
- **Anyone with the link:** off by default. Choose Viewer or Editor. People must be signed in.
- **Copy link.**

```
┌─ Share "NQ – Team" ───────────────────────── ✕ ┐
│ Add people [ email            ] [Editor ▾] [+] │
│ ● You    Owner                                 │
│ ● Sara   Editor ▾                              │
│ ● John   Viewer ▾                              │
│                                                │
│ Editors can change                             │
│  (•) Everyone's drawings                       │
│  ( ) Only their own (applies to you too)       │
│                                                │
│ Anyone with the link  [off]  [Viewer ▾]        │
└────────────────────────────────────────────────┘
```

### Colors
Drawings keep the colors their author picked, so the analysis stays readable. Each person has a color, used for their dot in the People list, the selection handles, and the author tag on hover.

### History (phase 3)
A **History** tab next to People in the Analyses panel, for shared analyses:

```
┌─ NQ – Team ───────────────────────┐
│ [People]  [History]               │
│ Today                             │
│ ● Sara  moved   21,500 line  2m   │
│ ● John  deleted VWAP line    15m  │  [Restore]
│ ● You   added   Opening range 1h  │
└───────────────────────────────────┘
```

- Each entry shows who, what, which drawing, and when. Clicking an entry highlights that drawing on the chart.
- **Deleted drawings can be restored** by anyone allowed to change them under the current editing mode.
- Entries are kept for 30 days (placeholder). Rewinding the whole analysis to a past moment comes later.

A clickable mockup was reviewed and approved: `.claude/tmp/analyses-mockup.html` (local only).

---

## 3. Rules

### Roles

| Action | Viewer | Editor | Owner |
|---|:-:|:-:|:-:|
| See the analysis, hide or show people, see history | ✓ | ✓ | ✓ |
| Add drawings, edit and delete **their own** | | ✓ | ✓ |
| Edit or delete **anyone's** drawings | | ✓ in "Everyone's" mode | ✓ in "Everyone's" mode |
| Rename | | ✓ | ✓ |
| Choose the editing mode | | | ✓ |
| Invite, change roles, remove people, link settings | | | ✓ |
| Delete the analysis, transfer ownership | | | ✓ |

### Editing mode (set by the Owner)
- **Everyone's drawings** (default): any Editor, the Owner included, can move, restyle or delete any drawing.
- **Only their own:** each person's drawings are locked to everyone else, **the Owner included**. Others can see them and hide them, but not change them. A locked drawing shows a small lock and its author on hover. The Owner can still remove people or delete the whole analysis.
- Switching mode applies right away to everyone who has it open.

### Behaviour
1. **Instrument lock:** an analysis belongs to one instrument for good. Futures use the root symbol (NQ, not NQZ25), so it survives the contract roll. *This also fixes today's bug where futures drawings vanish after the roll.*
2. **Default:** every instrument has a Default analysis. All existing drawings move into it, with no visible change.
3. **New layouts:** charts start on Default, which is today's behavior.
4. **Layouts remember** which analysis each chart shows.
5. **Live:** others' changes appear instantly.
6. **Same drawing changed by two people:** the last change wins. A drawing someone else is moving shows their name.
7. **Undo** only undoes your own changes.
8. **Role lowered or removed while open:** the next change is refused, it snaps back, and a notice explains why. If you're removed, the analysis closes and the chart goes back to Default.
9. **Owner deletes their account:** ownership passes to the longest-standing Editor. If there's no Editor, the owner is warned that the analysis will be deleted.
10. **Viewer without a broker connection (futures):** the drawings still show, with "Connect a broker to see prices". Crypto works without one.
11. **Guests:** Default only, saved in the browser as today. "+ New" and Share ask them to sign in.
12. **Invite notifications:** always shown in the app. An email is also sent, and each user can turn it on or off in Settings.
13. **Bot drawings** (`docs/futures/bot-trading/`): they go into a separate "Bot" analysis per instrument. Low priority.

### Open questions
- **Limits:** analyses per instrument, drawings per analysis, people per analysis. Free vs Pro? See `docs/shared/access-tiers/`.

---

## 4. Phases

1. **Private analyses.** The Analyses panel, chart label, create, rename, delete and switch, Default migration, the futures-roll fix, layouts remembering analyses. No sharing yet.
2. **Sharing and live editing.** The share window, roles, the editing mode, email invites, "Shared with me", live updates, per-person show/hide, locks.
3. **Links, history and polish.** "Anyone with the link", the History tab with restore, ownership transfer, notices.
4. **Later.** Who's online and live cursors, rewinding a whole analysis, shared layouts that bring their analyses along.

### Sharing several things (decided)

| You want | Use |
|---|---|
| Share one analysis | Share button on the analysis |
| Share several, once | **Multi-select → Share**: one window, one invite listing them all |
| An ongoing stream, where new analyses go to the same people automatically | **Shared folder** |
| Colleagues follow your list of instruments (optionally seeing your drawings, view only), and new symbols join automatically | **Share the watchlist** |

- A **new** analysis is never shared automatically. It stays private until you share it. Only a shared folder, or a shared watchlist's new symbols, add things on their own, because that's what you chose them for.
- Build order: **A** multi-select, then **B** watchlist sharing, then **C** shared folders. All three are built.

**A. Multi-select (built)**
- Hovering a row shows a checkbox just under its coin logo, overlapping its bottom edge. (Analyses outside folders line up with the folder icons; only those inside a folder are indented.) Once one is ticked, every row shows a box and clicking ticks or unticks it. Ctrl-click adds a row, Shift-click selects a range, and Esc or ✕ ends selecting. Default can't be ticked.
- While selecting, the header becomes a bar: **"N selected · Share · Delete · ✕"**. A line under it explains mixed selections, e.g. "Share applies to your 2. Delete removes your 2 and leaves 1 shared with you."
- **Share** opens one window: email plus role, applied to every selected analysis you own. Private ones are shared first. The other person gets **one** notice and **one** email: "X shared 10 analyses with you."
- **Delete** asks once, listing what gets deleted and what gets left. If every selected analysis is private, the "Don't ask again" setting applies.
- **"Shared with me"** is grouped by who shared, e.g. "From sara@… (10)".
- **People** (header button): everyone you share with, how many of your analyses each person has and their role, plus **Remove from all**.

**B. Watchlist sharing (built):** a way to let colleagues follow your list. There are no roles and no access management.
- Open the Watchlist menu (the list name) and choose **Share…**. Opening the window shares the list, so its link is ready to copy. You can also type an email. Signed-in accounts only; hidden in the demo build.
- The other person gets a notice and an email (if they allow share emails), and the list appears under **"Shared with me"** in their Watchlist menu and in Open list. Picking it shows it in the panel with "From <owner> · view only". It is **follow only**: it stays in sync with your list (name, symbols added or removed, order), and they can't change it. There's no + button and no remove bin.
- **"Include my drawings (view only)"** is a checkbox in the share window, off by default. When it's on, they see each symbol's **Default** drawings live and read-only. Clicking a symbol in the followed list shows those drawings on the chart. They also appear in their Analyses panel under "Shared with me", named after the list. They can't be ticked, shared, renamed or left there; Duplicate makes a private copy. Your other analyses are never included; share those separately.
- A link (`?watchlist=<token>`) lets anyone signed in follow the list. A guest is asked to sign in first. Opening your own link just switches to that list.
- **Copy to my lists…** gives them their own independent list. If drawings were included, each symbol's drawings become a private analysis named after the copy. Nothing they do touches yours.
- **Stop following** removes it on their side. **Stop sharing** (in the share window) removes it for everyone; copies they made stay theirs. Deleting a shared list also stops sharing it. The share window also lists who follows, with a bin to remove someone or cancel an invite.
- Limits: 50 people per list, 500 symbols, 500 drawings per symbol.
- How it works: the owner's open tab sends the list and, when chosen, the Default drawings of its symbols to the server whenever they change (`watchlistShareSync.ts`, about 0.6 s after the last change). If the owner has no tab open, followers see the last version sent. On the server a shared list is keyed as `<owner id>:<list id>`, because list ids repeat across accounts (everyone's first list is `default`).

**C. Shared folders (built):** a folder with one access list. Analyses in it, including ones added later, are shared with its people automatically.
- **Folder button** in the Analyses header: "New folder". Folders show under **Mine**; by default above the loose analyses, and they can be mixed with them by dragging. **Default** stays pinned at the top. Click a folder to open or close it; the open state is remembered.
- Hovering a folder: **+** (new analysis of the selected chart's instrument inside it), **Share**, and **⋯** (Rename folder…, Delete folder).
- An analysis's **⋯ → Move to folder…** picks a folder (or "No folder", or "New folder…"). Inside a folder, the ⋯ menu also has **Move out of folder**. While selecting several, the bar has a **Move** button too.
- **Drag to reorder:** drag one of your analyses onto another and a line shows whether it lands above or below. Dropping next to a row in a folder (or outside) also moves it there. Folders and loose analyses can be dragged above or below each other: drop on the top or bottom edge of a folder to land beside it, on its middle to go into it. Hovering a group of loose analyses that has a folder after it shows a floating **+** under it, which creates the new analysis right there. The order is personal and saved with your settings; analyses you haven't placed come after, oldest first.
- **Drag and drop** (once you have a folder): drag one of your analyses onto a folder to put it in. While dragging one that's in a folder, a dashed **"Drop here to take it out of the folder"** area appears under the folders. Dragging a ticked row moves every ticked analysis of yours. The area under the pointer is outlined.
- **Right-click:** on an analysis, its own actions (Duplicate, Share, Rename, Move, Delete / Leave), plus **New analysis in <folder>** when it's inside one. On a folder or empty space: New analysis (in that folder) and New folder.
- **Duplicate** keeps the copy in the same folder as the original. In a shared folder, that means the copy is shared with the folder's people too.
- **Share folder** window: email plus role (Viewer or Editor) for everyone in it, change roles, remove people, cancel invites, **Stop sharing**. A role applies to every analysis in the folder.
- Sharing a folder puts every analysis in it on the server and gives its people access. After that, a new analysis created in it or moved into it reaches them immediately, with a notice. Moving one out takes it away from them. Someone added directly to an analysis keeps it either way.
- People it's shared with see the analyses under "Shared with me", grouped as **"From <owner> · <folder> (n)"**. They get one notice and one email for the whole folder.
- **Delete folder** never deletes analyses: they move out. If it was shared, its people lose what they got through it.
- **People → Remove from all** also removes the person from your shared folders, so later analyses don't reach them.
- Folders live in your settings. A folder exists on the server only once it's shared (`analysis_folders`, `folder_members`, `folder_invites`); access gained through a folder is marked on the membership (`via_folder`) so it can be taken away again without touching direct invites.

---

## 5. What phase 1 built

- **Analyses panel** (right rail, under Alerts): `[Symbol] [All]` tabs, **+ New**, and click to show an analysis on the selected chart. Hovering a row shows **Duplicate**, **Share** and **⋯** (Rename, Delete or Leave), and the text shortens to make room. On the row already shown on the chart, **one click on the name renames it** in place (text cursor). The name keeps its look while you edit, and the cursor starts where you clicked. A double click selects the whole name, whether or not you're already editing. Clicking that row elsewhere does nothing (arrow cursor, no tooltip). Default only gets Duplicate. Deleting a private analysis asks first, with a **"Don't ask again"** box. Settings → Alerts → Analyses → "Ask before deleting an analysis" turns the question back on. Deleting or leaving a shared analysis always asks.
  - Under "All", clicking an analysis of another instrument switches the selected chart to that instrument first. Futures go to the current front month.
  - Guests: + New opens sign-in. Hidden in the demo build.
- **Quick create:** a round **+** under the list under Mine, and one under each open folder's analyses, starts a new analysis there. A **+** floats over the bottom edge of what you hover: under the last item of an open folder or of a group of loose analyses, and right under the name of an empty folder. Each **+** shows only on hover: a folder's while the pointer is on that folder, the other while it's elsewhere in the list. **Right-click** empty space or a folder for **New analysis** (in that folder) and **New folder**; an analysis has its own menu.
- **Chart label** under the symbol line: the analysis name. It only appears once that instrument has an analysis besides Default, so charts look unchanged for people who don't use analyses. Clicking it selects the chart and opens the panel (already open for that chart: the panel glows).
- **Drawing toolbar "Clear All Drawings"** clears the selected chart's analysis only. A bot `clear-chart` only clears Default drawings.
- **Edit toolbar, news markers and undo** work inside the chart's analysis.
- **Futures roll fix:** drawings now carry over to the next contract month.
- **Code:** `frontend/src/analyses/` (scope helpers, `useChartAnalysisId`), `store/slices/analysesSlice.ts`, `ChartPane.analysisId` and `setChartAnalysis`, `components/analyses/` (`AnalysesPanel`, `AnalysisLabel`, `analysisActions`).
- **Not yet:** Bot analysis (bot drawings still go to Default).

## 6. Technical notes (for implementation)

- **Instrument key:** for broker futures, the root from `contractRoot()` in `layoutTemplates/snapshot.ts`. For everything else, the contract id. Today drawings are matched by exact `contractId` in about 6 places (`useChartDrawings`, `DrawingEditToolbar`, `useHistoricalBars`, `useNewsEvents`…). Replace them with one selector for "drawings of the pane's analysis".
- **Drawing** gets `analysisId` and `authorId`. About 10 creation sites should use one helper that fills these in.
- **ChartPane** gets an optional `analysisId`. When it's missing, the chart shows Default (`default:<instrumentKey>`, derived, never stored). Layout snapshots copy the whole pane, so layouts remember it automatically.
- **Phase 1 storage:** private analyses and their drawings stay in the per-account settings document, as drawings do today.
- **Phase 2 storage:** shared analyses live on the server, one row per drawing, so two people editing different drawings never overwrite each other. Tables: analyses, members, drawings, link tokens (`backend/src/identity/db.ts`). Sharing a private analysis uploads it.
- **Real-time:** a live channel per analysis. The server checks access when someone joins and on every change. The existing push stream (`backend/src/routes/drawingRoutes.ts`) can be extended with per-analysis channels and sign-in checks. Moving to WebSockets can wait for presence.
- **Conflicts:** last change wins per drawing, ordered by the server. No document merging is needed.
- **UI pieces:** `SidePanelShell` plus a `RightRail` item (like `AlertsPanel`), `shared/` Button, Toggle, Modal, Popover.
- **Related docs:** `docs/shared/drawing-tools/`, `docs/shared/layout-templates/`, `docs/shared/settings-persistence/`.

---

## 7. What phase 2 built

- **Sharing:** "Share…" on a private analysis (Analyses panel, bottom section) uploads it, and you become the Owner. The **Share window** has an email invite with a role, the member list (change role, remove), pending invites (cancel), and "Editors can change": Everyone's / Only their own.
- **Shared with me** section in the panel. Row subtitles: Private / Shared · N people / by owner · role. Hovering a shared row gives Delete (Owner, deletes for everyone) or Leave (others).
- **People list** for the selected chart's shared analysis, with a show/hide switch per person (personal, remembered).
- **Live editing:** drawings sync both ways as they change. A refused change shows a notice and snaps back. Reconnects reload everything.
- **Locks:** a Viewer or a locked drawing can be selected, and the edit bar shows "View only" or "Locked · drawn by …" instead of tools. Moves, deletes, clear-all and undo skip it.
- **Chart label:** colored people dots, and "view only" for Viewers.
- **Invites:** in-app notice. Email via the mailer, which can be turned off in Settings → Alerts → Shared Analyses. Invites to an email without an account wait until that person signs up and confirms their email.
- **Duplicate** (copy icon on hover, any analysis, Default included): a new private analysis holding a copy of its drawings.
- **Your Default** analysis isn't shared directly. The bottom section offers **"Share a copy…"**, which names a copy, makes it the chart's analysis, shares it, and opens the Share window. Default keeps its own drawings.
- **Known limits:** your own changes made in a second tab of the same account don't show live in the first tab (they do after a refresh). Ownership transfer and "anyone with the link" are phase 3.
- **Code:**
  - Server: `backend/src/routes/analysisRoutes.ts`, `backend/src/analyses/` (`analysisAccess.ts` rules, `analysisEvents.ts` live stream), tables in `identity/db.ts`.
  - App: `analyses/sharedSync.ts` (diff, send, apply), `hooks/useSharedAnalysesSync.ts`, `services/analysisService.ts`, `analyses/personalDrawings.ts` (keeps shared drawings out of personal saves), `components/analyses/ShareAnalysisModal.tsx`, locks in `store/slices/drawingsSlice.ts`.

## 8. Implementation plan: Phase 2 (sharing and live editing)

### How it works, in one picture
```
 Your browser                          Server                         Sara's browser
 draw / move / delete ──► store ──► sync ──PUT/DELETE──► check access ──► save row
                                                          │
                          ◄──────── live stream ◄─────────┴─────────► live stream ──► store ──► chart
```
Chart code is unchanged: drawings of a shared analysis sit in the same drawings list. A **sync layer** watches that list, sends changes to the server, and applies changes coming from others.

### Server (`backend/`)
- **Tables** (`identity/db.ts`, `CREATE TABLE IF NOT EXISTS`):
  - `analyses`: id, owner, instrument key, name, contract, editing mode (`all` | `own`), link token and link role (phase 3), timestamps.
  - `analysis_members`: analysis, user, role (`owner` | `editor` | `viewer`), added at.
  - `analysis_invites`: analysis, email, role. For emails without an account yet, these turn into memberships when that person signs up.
  - `analysis_drawings`: id, analysis, author, data (JSON), version, updated by, updated at, deleted at. Deletes are soft, which is ready for history and restore.
  - `analyses.folder_id` and `analysis_members.via_folder`, plus `analysis_folders`, `folder_members`, `folder_invites`: shared folders (section C).
  - `shared_watchlists` (id `<owner>:<list>`, list id, name, symbols, include drawings, link token), `watchlist_followers`, `watchlist_invites`, `watchlist_drawings` (owner's Default drawings per instrument): watchlist sharing (section B).
- **Access rules in one place** (`analysisAccess.ts`): `canView`, `canManage`, `canEditDrawing(member, drawing, mode)`. Every route and the live stream use them.
- **Routes** `/analyses` (signed in only):
  - `GET /`: shared analyses I'm in, with members and my role.
  - `POST /:id/share`: turns a private analysis into a shared one by uploading it and its drawings. The sharer becomes Owner.
  - `PATCH /:id`: name (Editors and Owner), editing mode (Owner).
  - `DELETE /:id` (Owner), `POST /:id/leave` (others).
  - Members: `POST /:id/members` {email, role}, `PATCH /:id/members/:userId`, `DELETE /:id/members/:userId` (Owner).
  - Drawings: `GET /:id/drawings`, `PUT /:id/drawings/:drawingId` (create or change), `DELETE /:id/drawings/:drawingId`.
  - `GET /events`: one live stream per signed-in user, carrying every shared analysis they're in. It uses the same pattern as `/alerts/events`.
  - Folders (owner): `GET /folders`, `POST /folders/:fid/share`, `PATCH /folders/:fid`, `DELETE /folders/:fid` (stop sharing), members `POST|PATCH|DELETE /folders/:fid/members…`, `DELETE /folders/:fid/invites/:email`. `POST /:id/share` and `PATCH /:id` take `folderId`.
- **Routes** `/watchlists` (`watchlistShareRoutes.ts`, signed in only): `GET /` (lists I share and follow), `POST /:listId/share`, `PATCH /:listId` (name, symbols, include drawings), `PUT /:listId/drawings` {byKey}, `DELETE /:listId` (stop), followers `POST|DELETE /:listId/followers…`, `DELETE /:listId/invites/:email`; followers use the full id: `GET /:id/drawings`, `DELETE /:id/follow`, and `POST /follow/:token` for links.
- **Live events:** `drawing.upserted`, `drawing.deleted`, `analysis.updated` (name or mode), `members.changed`, `access.removed`, `invited`, `invited.batch` (with `folder` for folder invites), and for watchlists `watchlist.added`, `watchlist.updated`, `watchlist.drawings`, `watchlist.removed`, `watchlist.owner` (on the same stream).
- **Invite email** through `identity/mailer.ts`, skipped if the person turned invite emails off.
- **Limits** (placeholders until decided): 500 drawings per analysis, 20 people per analysis, and a rate limit on drawing changes.

### Browser (`frontend/`)
- **Store:** `sharedAnalyses` (from the server: members, my role, mode). Not saved in the personal settings document. Shared drawings live in `drawings` but are **left out** of browser storage and settings saves. The server is their source of truth.
- **Sync hook** `useSharedAnalysesSync`: loads the list and drawings, opens the live stream, and diffs `drawings` for shared analyses to send PUT or DELETE. Incoming events are applied without being echoed back.
  - **Refused change** (access lost): reload that analysis from the server, which snaps the drawing back, and show a notice.
  - **Reconnect** (sleep or network): reload all shared analyses.
- **Authors:** new drawings in a shared analysis get `authorId`.
- **Locks:** one helper `canEditDrawing(drawing)` is checked by drag, resize, the edit toolbar, delete and clear-all. A Viewer, or a locked drawing, can be selected but not changed, and shows a lock.
- **Undo:** skips entries for drawings that someone else has changed since, or that are now locked.
- **Analyses panel:**
  - A "Shared with me" section.
  - For the selected chart's shared analysis: a **People** list with role and a show/hide toggle per person. Hidden people are personal and remembered.
  - **Share…** opens the Share window. **Leave** is for non-owners.
- **Share window** (`shared/Modal`, Button, Toggle, `SELECTED_TEXT` styles), added to the dev dialog gallery.
- **Chart label:** 👥 and members' color dots when shared.
- **Removed from an analysis:** the chart falls back to Default and a notice says why.

### Order of work
1. Server: tables, access rules, routes, live stream.
2. Browser: store, sync hook, sharing a private analysis, "Shared with me".
3. Share window and People list, editing mode, locks.
4. Invite emails, notices, Settings switch for invite emails.
5. Docs plus the test list below.

### Test list
1. Share "Team" with a second account as Editor. It appears in their "Shared with me". Both draw, and the lines appear live on both sides.
2. "Only their own": neither person, the Owner included, can move the other's line. The lock shows.
3. Change the second account to Viewer while it's open: its next change is refused and snaps back, with a notice.
4. Remove them: the analysis disappears for them and the chart goes back to Default.
5. Hide a person: their lines disappear only for you.
6. Go offline, make changes on the other account, come back: everything catches up.
7. Your private analyses and Default never reach the server tables.

