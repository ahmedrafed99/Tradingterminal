import { describe, it, expect } from 'vitest';
import { instrumentLogoSpec } from '../utils/instrumentLogo';

describe('instrumentLogoSpec', () => {
  it('pairs two flags for forex, ignoring broker decorations', () => {
    expect(instrumentLogoSpec('EURUSD')).toEqual({ kind: 'forex', base: 'eu', quote: 'us' });
    expect(instrumentLogoSpec('EUR/GBP.m')).toEqual({ kind: 'forex', base: 'eu', quote: 'gb' });
    expect(instrumentLogoSpec('USDCNHpro')).toEqual({ kind: 'forex', base: 'us', quote: 'cn' });
  });

  it('recognises metals, indices, energy and crypto', () => {
    expect(instrumentLogoSpec('XAUUSD').kind).toBe('metal');
    expect(instrumentLogoSpec('US500.cash')).toMatchObject({ kind: 'index', flag: 'us' });
    expect(instrumentLogoSpec('US2000')).toMatchObject({ kind: 'index', badge: { text: '2K' } });
    expect(instrumentLogoSpec('XTIUSD')).toMatchObject({ kind: 'energy', energy: 'oil' });
    expect(instrumentLogoSpec('XNGUSD')).toMatchObject({ kind: 'energy', energy: 'gas' });
    expect(instrumentLogoSpec('BTCUSD')).toEqual({ kind: 'crypto', base: 'BTC' });
  });

  it('gives anything else a monogram', () => {
    expect(instrumentLogoSpec('TSLA.US')).toMatchObject({ kind: 'monogram', text: 'TS' });
  });
});
