import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.hoisted(() => {
  vi.stubGlobal('document', { documentElement: {} });
  vi.stubGlobal('getComputedStyle', () => ({ getPropertyValue: () => '' }));
  vi.stubGlobal('sessionStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} });
});

import { useStore } from '../store/useStore';
import { showToast, toastText } from '../utils/toast';

const lastToast = () => useStore.getState().toasts.at(-1)!;

describe('toasts', () => {
  beforeEach(() => useStore.getState().clearToasts());

  it('keeps errors on screen until closed', () => {
    showToast('error', 'Order placement failed');
    expect(lastToast().duration).toBeNull();
  });

  it('closes other kinds on their own', () => {
    for (const kind of ['success', 'info', 'warning'] as const) {
      showToast(kind, 'Message');
      expect(lastToast().duration).toBeGreaterThan(0);
    }
  });

  it('copies the title and the message', () => {
    expect(toastText({ title: 'Order placement failed', detail: 'Not enough margin.' }))
      .toBe('Order placement failed\nNot enough margin.');
    expect(toastText({ title: 'Condition armed' })).toBe('Condition armed');
  });
});
