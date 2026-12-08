import { describe, it, expect } from 'vitest';
import { visibleCount } from '../utils/overflow';

const none = { index: -1, buttonWidth: 0 };

describe('one-line row with a More menu', () => {
  it('shows everything when it all fits', () => {
    expect(visibleCount([50, 50, 50], 158, 4, 40, none)).toBe(3);
  });

  it('keeps room for the More button when it does not', () => {
    expect(visibleCount([50, 50, 50], 157, 4, 40, none)).toBe(2);
  });

  it('keeps room for a wider button naming a hidden selection', () => {
    expect(visibleCount([50, 50, 50], 150, 4, 40, { index: 2, buttonWidth: 90 })).toBe(1);
  });

  it('stays with the More button when the selection is already visible', () => {
    expect(visibleCount([50, 50, 50], 150, 4, 40, { index: 0, buttonWidth: 90 })).toBe(2);
  });
});
