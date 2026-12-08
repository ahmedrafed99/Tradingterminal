import { describe, expect, it } from 'vitest';
import source from '../components/watchlist/WatchlistPanel.tsx?raw';

/**
 * The last column is wrapped to hold the remove button. A plain block wrapper puts its value
 * on a taller text line, so it sits lower than the other columns. Layout can't be measured in
 * tests, so this guards the wrapper's classes.
 */
describe('watchlist row', () => {
  it('keeps the last column level with the others', () => {
    const wrapper = source.match(/key="last-cell" className="([^"]*)"/);
    expect(wrapper?.[1].split(' ')).toContain('grid');
  });
});
