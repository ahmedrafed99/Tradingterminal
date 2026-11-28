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
// The timeframe selector is the one exception (white bg, dark text) — leave it as is.
export const SELECTED_TEXT = 'text-(--color-warning)';
export const SELECTED_COLOR = 'var(--color-warning)';

// ── Input variants ──
export const INPUT_BASE = 'w-full border rounded-lg text-sm text-white placeholder-(--color-text-dim) focus:outline-none focus:border-(--color-accent) disabled:opacity-50 transition-colors';
export const INPUT_DARK = `${INPUT_BASE} bg-(--color-input) border-(--color-border)`;
// Dialog inputs: neutral fill (same as the Indicators search) and a grey focus border, never blue
export const INPUT_SURFACE = 'w-full border rounded-lg focus:outline-none focus:border-(--color-text-dim) disabled:opacity-50 transition-colors bg-(--color-input) border-(--color-border) text-[13px] text-(--color-text) placeholder-(--color-text-muted)';
