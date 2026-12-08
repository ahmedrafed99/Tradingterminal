/**
 * How many items of a one-line row stay visible before the rest go into a "More" menu.
 * The menu button shows the selected item when that one is hidden, so it may need more room.
 */
export function visibleCount(
  widths: number[],
  available: number,
  gap: number,
  moreWidth: number,
  selected: { index: number; buttonWidth: number },
): number {
  const total = widths.reduce((sum, w) => sum + w + gap, -gap);
  if (total <= available) return widths.length;

  const fit = (buttonWidth: number) => {
    let used = buttonWidth;
    let count = 0;
    while (count < widths.length && used + widths[count] + gap <= available) used += widths[count++] + gap;
    return count;
  };

  const count = fit(moreWidth);
  return selected.index < count ? count : fit(selected.buttonWidth);
}
