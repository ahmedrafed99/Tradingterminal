// A page refresh keeps last time's layout in place until the broker answers.
import { beforeEach, describe, expect, it } from 'vitest';
import { createShellSlice, selectAwaitingBroker, selectShellPart, type ShellSlice } from '../store/slices/shellSlice';

let state: ShellSlice;
const connectedState = (connected: boolean) => ({ ...state, connected });

beforeEach(() => {
  state = createShellSlice((fn) => { state = { ...state, ...fn(state) }; });
});

describe('shell layout memory', () => {
  it('holds a part that was on screen last time while the session is restored', () => {
    state.setShellParts({ topBar: true, trading: true, alerts: true, layouts: true });
    expect(selectShellPart(state, 'topBar', false)).toBe(true);
    expect(selectAwaitingBroker(connectedState(false))).toBe(true);
  });

  it('drops the held part once the restore ends without it', () => {
    state.setShellParts({ topBar: true, trading: true, alerts: true, layouts: true });
    state.endSessionRestore();
    expect(selectShellPart(state, 'topBar', false)).toBe(false);
    expect(selectAwaitingBroker(connectedState(false))).toBe(false);
  });

  it('holds nothing for someone who had no trading layout', () => {
    expect(selectShellPart(state, 'trading', false)).toBe(false);
    expect(selectAwaitingBroker(connectedState(false))).toBe(false);
  });

  it('shows broker data as soon as the broker is connected', () => {
    state.setShellParts({ topBar: true, trading: true, alerts: false, layouts: false });
    expect(selectAwaitingBroker(connectedState(true))).toBe(false);
  });

  it('remembers the price scale width per instrument', () => {
    state.rememberPriceScaleWidth('NQ', 74);
    state.rememberPriceScaleWidth('ES', 62);
    expect(state.priceScaleWidths).toEqual({ NQ: 74, ES: 62 });
  });
});
