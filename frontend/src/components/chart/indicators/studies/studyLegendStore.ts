import { useSyncExternalStore } from 'react';

/** One value shown after a study's name in the legend (e.g. RSI "54.12"). */
export interface LegendValue { text: string; color: string }

/**
 * Live legend data for one chart's studies, written by StudiesController and
 * read by the legends: the values under the crosshair (or the last bar), and
 * where each study pane starts, so its legend can sit inside it.
 * Outlives chart re-creation (one per CandlestickChart).
 */
export class StudyLegendStore {
  private _values = new Map<string, LegendValue[]>();
  private _paneTops = new Map<string, number>();
  private _version = 0;
  private _listeners = new Set<() => void>();

  subscribe = (fn: () => void): (() => void) => {
    this._listeners.add(fn);
    return () => { this._listeners.delete(fn); };
  };

  getVersion = (): number => this._version;

  values(uid: string): LegendValue[] | undefined {
    return this._values.get(uid);
  }

  /** Top of the pane that holds study `uid`, in px from the chart's top; undefined = on the price chart. */
  paneTop(uid: string): number | undefined {
    return this._paneTops.get(uid);
  }

  setValues(values: Map<string, LegendValue[]>): void {
    if (sameValues(this._values, values)) return;
    this._values = values;
    this._emit();
  }

  setPaneTops(tops: Map<string, number>): void {
    if (tops.size === this._paneTops.size && [...tops].every(([k, v]) => this._paneTops.get(k) === v)) return;
    this._paneTops = tops;
    this._emit();
  }

  private _emit(): void {
    this._version++;
    for (const fn of this._listeners) fn();
  }
}

function sameValues(a: Map<string, LegendValue[]>, b: Map<string, LegendValue[]>): boolean {
  if (a.size !== b.size) return false;
  for (const [k, va] of a) {
    const vb = b.get(k);
    if (!vb || vb.length !== va.length) return false;
    for (let i = 0; i < va.length; i++) if (va[i].text !== vb[i].text || va[i].color !== vb[i].color) return false;
  }
  return true;
}

/** Re-renders the caller whenever the store changes. */
export function useStudyLegendStore(store: StudyLegendStore | undefined): void {
  useSyncExternalStore(
    store?.subscribe ?? noopSubscribe,
    store?.getVersion ?? zero,
  );
}

const noopSubscribe = () => () => {};
const zero = () => 0;
