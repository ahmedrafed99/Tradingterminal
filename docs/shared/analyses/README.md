# Feature: Analyses (separate analyses per instrument, each shareable)

**Status**: Phase 1 (private analyses) built, not yet tested by the user. Phases 2–4 planned.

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
Each chart's header shows a small label with the analysis name, and colored dots when it's shared: `NQ · 5m  [👥 Team ●●●]`. This shows at a glance which analysis you're drawing in. Clicking it opens the Analyses panel.

### Share window
- **Add people by email**, with a role (Editor or Viewer).
- **Member list**, where the Owner can change a role or remove someone.
- **Anyone with the link:** off by default. Choose Viewer or Editor. People must be signed in.
- **Copy link.**

### Colors
In a shared analysis, each person's drawings get that person's color, and the selection handles use it too. In a private analysis, drawings keep their own colors.

A clickable mockup was reviewed and approved: `.claude/tmp/analyses-mockup.html` (local only).

---

## 3. Rules

### Roles

| Action | Viewer | Editor | Owner |
|---|:-:|:-:|:-:|
| See the analysis, hide or show people | ✓ | ✓ | ✓ |
| Add drawings, edit and delete **their own** | | ✓ | ✓ |
| Edit or delete **anyone's** drawings | | *open question* | ✓ |
| Rename | | ✓ | ✓ |
| Invite, change roles, remove people, link settings | | | ✓ |
| Delete the analysis, transfer ownership | | | ✓ |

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
- **Editors and others' drawings:** can an Editor edit or delete other people's drawings, or only their own? Leaning towards: only their own, and the Owner can do anything.
- **Limits:** analyses per instrument, drawings per analysis, people per analysis. Free vs Pro? See `docs/shared/access-tiers/`.

---

## 4. Phases

1. **Private analyses.** The Analyses panel, chart label, create, rename, delete and switch, Default migration, the futures-roll fix, layouts remembering analyses. No sharing yet.
2. **Sharing and live editing.** The share window, roles, email invites, "Shared with me", live updates, per-person show/hide.
3. **Links and polish.** "Anyone with the link", author name on hover, ownership transfer, notices.
4. **Later.** Who's online and live cursors, version history, shared layouts that bring their analyses along.

---

## 5. What phase 1 built

- **Analyses panel** (right rail, under Alerts): `[Symbol] [All]` tabs, **+ New**, and click to show an analysis on the selected chart. Hover a row for Rename / Delete (Default has neither).
  - Under "All", clicking an analysis of another instrument switches the selected chart to that instrument first. Futures go to the current front month.
  - Guests: + New opens sign-in. Hidden in the demo build.
- **Chart label** under the symbol line: the analysis name. It only appears once that instrument has an analysis besides Default, so charts look unchanged for people who don't use analyses. Clicking it selects the chart and opens the panel.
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
