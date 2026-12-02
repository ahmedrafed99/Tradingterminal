export const HIGHLIGHT_SIDE_PANEL_EVENT = 'highlight-side-panel';

/** Flash the open side panel, to point at it when asked to open what is already open. */
export function highlightSidePanel(): void {
  window.dispatchEvent(new Event(HIGHLIGHT_SIDE_PANEL_EVENT));
}
