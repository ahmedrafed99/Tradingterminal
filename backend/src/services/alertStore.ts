import fs from 'fs';
import path from 'path';
import type { Alert, CreateAlertInput, PatchAlertInput } from '../types/alert';

/**
 * Price alert persistence — same pattern as conditionStore:
 * in-memory array, debounced writes to data/alerts.json.
 */

const DATA_DIR = path.join(__dirname, '..', '..', 'data');
const FILE = path.join(DATA_DIR, 'alerts.json');
const DEBOUNCE_MS = 500;

let alerts: Alert[] = [];
let writeTimer: ReturnType<typeof setTimeout> | null = null;

function ensureDataDir(): void {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
}

function writeNow(): void {
  ensureDataDir();
  // Write to a temp file then rename so a crash mid-write can't corrupt the store.
  const tmp = `${FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(alerts, null, 2));
  fs.renameSync(tmp, FILE);
}

function loadFromDisk(): void {
  ensureDataDir();
  if (!fs.existsSync(FILE)) {
    alerts = [];
    return;
  }
  try {
    const loaded = JSON.parse(fs.readFileSync(FILE, 'utf-8')) as Alert[];
    // Alerts are for signed-in accounts only; drop any left over from guest sessions.
    alerts = loaded.filter((a) => typeof a.userId === 'number');
    if (alerts.length !== loaded.length) {
      console.log(`[alertStore] dropped ${loaded.length - alerts.length} guest alert(s)`);
      scheduleSave();
    }
  } catch {
    console.warn('[alertStore] corrupt alerts.json — starting empty');
    alerts = [];
  }
}

function scheduleSave(): void {
  if (writeTimer) clearTimeout(writeTimer);
  writeTimer = setTimeout(() => {
    writeTimer = null;
    try {
      writeNow();
    } catch (err) {
      console.error('[alertStore] save failed:', err instanceof Error ? err.message : err);
    }
  }, DEBOUNCE_MS);
}

/** Force an immediate write (call on shutdown). */
export function flushSync(): void {
  if (writeTimer) clearTimeout(writeTimer);
  writeTimer = null;
  writeNow();
}

let counter = 0;
function nextId(): string {
  counter++;
  return `alert_${Date.now()}_${counter}`;
}

// ---------------------------------------------------------------------------
// Queries
// ---------------------------------------------------------------------------

export function getAll(): Alert[] {
  return alerts;
}

export function getForUser(userId: number): Alert[] {
  return alerts.filter((a) => a.userId === userId);
}

/** Alerts still watching the market (active or paused) — what the per-account cap counts. */
export function countLiveForUser(userId: number): number {
  return alerts.filter((a) => a.userId === userId && (a.status === 'active' || a.status === 'paused')).length;
}

export function getById(id: string): Alert | undefined {
  return alerts.find((a) => a.id === id);
}

export function getActive(): Alert[] {
  return alerts.filter((a) => a.status === 'active');
}

// ---------------------------------------------------------------------------
// Mutations
// ---------------------------------------------------------------------------

export function create(input: CreateAlertInput, userId: number): Alert {
  const now = new Date().toISOString();
  const alert: Alert = {
    ...input,
    id: nextId(),
    userId,
    status: 'active',
    createdAt: now,
    updatedAt: now,
    triggerCount: 0,
  };
  alerts.push(alert);
  scheduleSave();
  return alert;
}

/** Merge fields into an alert (user edits and engine bookkeeping alike). */
export function update(
  id: string,
  patch: PatchAlertInput & Partial<Pick<Alert, 'status' | 'triggerCount' | 'lastTriggeredAt' | 'lastTriggerPrice' | 'lastFiredBarSec'>>,
): Alert | null {
  const idx = alerts.findIndex((a) => a.id === id);
  if (idx === -1) return null;
  alerts[idx] = { ...alerts[idx], ...patch, updatedAt: new Date().toISOString() };
  scheduleSave();
  return alerts[idx];
}

export function remove(id: string): boolean {
  const before = alerts.length;
  alerts = alerts.filter((a) => a.id !== id);
  if (alerts.length === before) return false;
  scheduleSave();
  return true;
}

loadFromDisk();
