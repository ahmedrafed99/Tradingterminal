import { createContext, useContext } from 'react';

/**
 * When true, Modal and Popover render their panel in place (no backdrop, no fixed
 * positioning, no Escape / click-outside closing). Used by the dev dialog gallery
 * to show every dialog side by side.
 */
export const InlineOverlayContext = createContext(false);

export function useInlineOverlay(): boolean {
  return useContext(InlineOverlayContext);
}
