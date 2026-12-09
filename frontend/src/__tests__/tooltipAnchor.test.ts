import { describe, expect, it } from 'vitest';
import { tooltipAnchorRect } from '../utils/tooltipAnchor';

const rect = (left: number, width: number) => ({ left, width }) as DOMRect;

/** A stand-in for a button that is wider than the icon inside it. */
function fakeButton(markedAsIcon: boolean) {
  const icon = { getBoundingClientRect: () => rect(300, 16) };
  return {
    hasAttribute: (name: string) => markedAsIcon && name === 'data-tip-icon',
    querySelector: () => icon,
    getBoundingClientRect: () => rect(200, 130),
  } as unknown as Element;
}

describe('tooltip anchor', () => {
  it('points at the icon when a wide button asks for it', () => {
    expect(tooltipAnchorRect(fakeButton(true)).left).toBe(300);
  });

  it('points at the whole element otherwise', () => {
    expect(tooltipAnchorRect(fakeButton(false)).left).toBe(200);
  });
});
