/**
 * What a tooltip points at. Normally the whole element. A button that is wider than
 * its icon (e.g. one that covers a row's value) marks itself `data-tip-icon`, and the
 * tooltip then points at the icon inside it.
 */
export function tooltipAnchorRect(el: Element): DOMRect {
  const icon = el.hasAttribute('data-tip-icon') ? el.querySelector('svg') : null;
  return (icon ?? el).getBoundingClientRect();
}
