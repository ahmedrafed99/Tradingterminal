/**
 * Reusable Tailwind class-string constants for repeated UI patterns.
 * Colors reference CSS custom properties from styles/tokens.css.
 */

// ── Section label (appears 14+ times) ──
export const SECTION_LABEL = 'text-xs uppercase tracking-wider text-(--color-text-muted)';

// ── Table row stripe (bottom-panel tabs) ──
export const TABLE_ROW_STRIPE = 'bg-(--color-table-stripe)/40';
export const TABLE_ROW_HOVER = 'hover:bg-(--color-surface)/50 transition-colors';
export const TABLE_ROW = `${TABLE_ROW_HOVER}`;

// ── Selected option (lists, pickers, tabs of choices): grey row + orange text ──
export const SELECTED_TEXT = 'text-(--color-warning)';
export const SELECTED_COLOR = 'var(--color-warning)';

// Backgrounds of a pickable item. Selected is always stronger than hover, and a selected
// item gets no hover fill (it would dim it). `!` so they win over Button's own variant.
export const OPTION_HOVER = 'hover:bg-(--color-hover-soft)!';
export const OPTION_SELECTED_BG = 'bg-(--color-hover-row)!';
// Written out in full: Tailwind only generates classes it can read literally in the source.
const OPTION_SELECTED_TEXT = 'text-(--color-warning)!';
/** Classes for one item of a list / picker / menu / set of choices. */
export const optionState = (selected: boolean) => (selected ? `${OPTION_SELECTED_BG} ${OPTION_SELECTED_TEXT}` : OPTION_HOVER);

// ── Input variants ──
export const INPUT_BASE = 'w-full border rounded-lg text-sm text-white placeholder-(--color-text-dim) focus:outline-none focus:border-(--color-accent) disabled:opacity-50 transition-colors';
export const INPUT_DARK = `${INPUT_BASE} bg-(--color-input) border-(--color-border)`;
// Dialog inputs: neutral fill (same as the Indicators search) and a grey focus border, never blue
export const INPUT_SURFACE = 'w-full border rounded-lg focus:outline-none focus:border-(--color-text-dim) disabled:opacity-50 transition-colors bg-(--color-input) border-(--color-border) text-[13px] text-(--color-text) placeholder-(--color-text-muted)';

/** A clickable result (P&L, Net): put CELL on the clickable area and VALUE on the figure, which grows on hover. */
export const RESULT_HOVER_CELL = 'group/result cursor-pointer';
export const RESULT_HOVER_VALUE = 'inline-flex items-center gap-1.5 rounded px-1 transition duration-200 ease-out group-hover/result:scale-115 group-hover/result:bg-(--color-hover-soft)';
