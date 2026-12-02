/**
 * Last known instrument lists, kept in localStorage so the symbol pickers can
 * render instantly (even after the app was closed) while a fresh copy loads in
 * the background. Never treated as authoritative: callers always refetch.
 */
const STORAGE_KEY = 'instrument-lists:v1';
/** localStorage is shared with the persisted app state — stay well below the browser quota. */
const MAX_CHARS = 500_000;

type Entries = Record<string, { value: unknown; ts: number }>;

let entries: Entries | null = null;

function load(): Entries {
  if (entries) return entries;
  try {
    entries = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') as Entries;
  } catch {
    entries = {};
  }
  return entries;
}

export function readInstrumentList<T>(key: string): T | null {
  return (load()[key]?.value as T | undefined) ?? null;
}

export function writeInstrumentList(key: string, value: unknown): void {
  const all = load();
  all[key] = { value, ts: Date.now() };
  try {
    let json = JSON.stringify(all);
    // Evict the least recently refreshed lists until it fits.
    const oldestFirst = Object.keys(all).sort((a, b) => all[a].ts - all[b].ts);
    while (json.length > MAX_CHARS && oldestFirst.length > 0) {
      delete all[oldestFirst.shift()!];
      json = JSON.stringify(all);
    }
    localStorage.setItem(STORAGE_KEY, json);
  } catch { /* storage unavailable or full — the in-memory copy still works */ }
}
