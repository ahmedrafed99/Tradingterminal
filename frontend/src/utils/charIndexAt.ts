/**
 * Character index in the text under a screen point (e.g. where a click landed on a label),
 * so an inline editor can put its caret there. Null if the browser can't tell.
 */
export function charIndexAt(x: number, y: number): number | null {
  const doc = document as Document & {
    caretPositionFromPoint?: (x: number, y: number) => { offset: number } | null;
  };
  if (doc.caretPositionFromPoint) return doc.caretPositionFromPoint(x, y)?.offset ?? null;
  return document.caretRangeFromPoint?.(x, y)?.startOffset ?? null;
}
