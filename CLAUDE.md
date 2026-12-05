# CLAUDE.md
be concise when talking.
don't mention technicalities (including code) unless user asks you

### When the user asks about a feature
read root readme.md file and use quick lookup table.

### When editing a component
read `.claude/components.json` first — use it to locate relevant files instead of re-exploring the codebase. After editing, update the component's entry if description, keywords, or notes changed.

### When creating a new UI component or reuse one  (modal, popover, menu, button, form, etc.)
refer to design-system.html

### After making code changes
don't commit unless user tests
if a feature changes, always update its relevant documentation

### Tests
run `npm test` in `frontend/` and `backend/` after code changes. never edit or skip a failing test just to make it pass: explain what changed in plain words and let the user decide. every bug fix gets a test. TopstepX rules: `docs/shared/testing/`.

# when debugging
don't log in console, log into a file. use `debugLog.log(tag, data)` from `src/utils/debugLog.ts` — auto-sends to the backend which writes to `log/debug-YYYY-MM-DD.log`. No setup needed.

## Architecture principles
always look for modularity, nothing is to be harcoded.

### Buttons
never create a raw `<button>` or a new button file. use `shared/Button.tsx`.
- variants: `ghost` | `filled` | `secondary` | `toolbar` | `tab` (with `active` prop)
- dialogs: main action = `filled` (solid light), other action (Cancel…) = `secondary`
- a clickable button never uses muted/grey text — only disabled buttons look faded
- adding a row to a list (targets, rules…): `shared/AddRowButton.tsx` (round + under the last row, label on hover) — not a "+ Add" link in the section header
- delete-row actions use a bin icon (`icons/TrashIcon`), not an X
- tones: `default` | `danger`

### Modals
use `shared/Modal.tsx`. pass `title` prop to get the standard header + X button for free — don't build a header div manually inside the modal.

### Icons
import from `components/icons/` (`XIcon`, `ChevronDown`, `ChevronRight`, `ChevronUp`).
inline SVGs only for one-off decorative icons local to a single component.
when the same SVG appears in 2+ places, extract it to `components/icons/`.
icon shape: `{ size?: number; className?: string }` — `stroke="currentColor"`, no hardcoded colors.

### Form controls
use `shared/Checkbox.tsx` and `shared/Toggle.tsx` — never `<input type="checkbox">` or a hand-rolled toggle div.
### Dialog gallery (dev only)
`http://localhost:5173/?dev=dialogs` renders every dialog and popup side by side with sample data (no sign-in or broker needed) — use it to check visual consistency. When adding a new Modal/Popover, add it to `frontend/src/dev/DialogGallery.tsx`. Modal and Popover render in place there via `InlineOverlayContext`.

### Selected options
selected item in a list / picker / menu / set of choices = grey row + orange text: `SELECTED_TEXT` / `SELECTED_COLOR` from `constants/styles.ts`.
a selected item always highlights stronger than a hovered one, everywhere. Use `optionState(selected)` from `constants/styles.ts` (or `OPTION_SELECTED_BG` / `OPTION_HOVER` when the text is coloured separately; `MenuItem` has a `selected` prop) — never hand-write the two backgrounds. A selected item gets no hover fill, and never set its background inline.

already-selected item that a click can't unselect (not a toggle): clicking it does nothing, so it gets the normal arrow cursor (`cursor-default`), no hover tooltip, and no click handler. Only the real actions inside it (buttons) show the hand cursor. Items that *can* be toggled off keep the hand cursor.

search fields: use `shared/SearchInput.tsx` (magnifier icon, neutral fill, grey focus border). other dialog text boxes: `INPUT_SURFACE` from `constants/styles.ts`.

### Cursor (hard rule)
anything clickable never shows the default arrow cursor: `cursor-pointer` (or a fitting one: `grab`, `text`, `col-resize`…). Disabled = `cursor-not-allowed`. A global base rule in `index.css` covers buttons, links, labels and selects; clickable `div`/`span` (onClick, onDoubleClick, onContextMenu) need `cursor-pointer` set explicitly. Never put `cursor-default` on something clickable.

### Tooltips
just set a `title` on the element. `shared/TooltipLayer` (mounted once) replaces every browser tooltip with the app's styled one. never build a custom tooltip — that includes hover-only labels (`group-hover:` text, `onMouseEnter` popups, SVG `<title>`). a trailing `(Ctrl+X)` shows as a grey shortcut; `data-tip-side="right"` opens it beside the element (vertical toolbars). `src/__tests__/tooltips.test.ts` fails on hand-made ones. rich hover panels (info cards, chart readouts) are not tooltips.

### Hover state
use CSS / Tailwind `hover:` classes. never `onMouseEnter`/`onMouseLeave` to swap inline styles.

## Zustand store versioning
`STORE_VERSION` constant in `frontend/src/store/useStore.ts` controls persist compatibility.
- Pre-commit hook (`.git/hooks/pre-commit`) auto-bumps it whenever any file in `frontend/src/store/` is staged — no manual edits needed.
- If persisted version > `STORE_VERSION`, state resets to defaults (protects against reverting to old commits with "future" state).
- Only bump manually if you need to force a reset without touching store files.
