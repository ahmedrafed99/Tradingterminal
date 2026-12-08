import { describe, expect, it } from 'vitest';
import { exposureText } from '../utils/openExposure';

describe('open exposure wording', () => {
  it('names the position and keeps the orders for the tooltip', () => {
    expect(exposureText({ positions: 1, orders: 2 })).toEqual({ label: '1 position', title: '1 position, 2 orders' });
  });

  it('names the orders when there is no position', () => {
    expect(exposureText({ positions: 0, orders: 1 })).toEqual({ label: '1 order', title: '1 order' });
  });

  it('pluralises positions', () => {
    expect(exposureText({ positions: 3, orders: 0 }).label).toBe('3 positions');
  });
});
