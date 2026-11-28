import fs from 'fs';
import path from 'path';
import type { Condition, CreateConditionInput, PatchConditionInput } from '../types/condition';
import { getOwnerUserId } from '../identity/admin';

// ---------------------------------------------------------------------------
// Persistence paths
// ---------------------------------------------------------------------------

const DATA_DIR = path.join(__dirname, '..', '..', 'data');
const FILE = path.join(DATA_DIR, 'conditions.json');

// ---------------------------------------------------------------------------
// In-memory state
// ---------------------------------------------------------------------------

let conditions: Condition[] = [];
let writeTimer: ReturnType<typeof setTimeout> | null = null;
const DEBOUNCE_MS = 500;

// ---------------------------------------------------------------------------
// Disk I/O
// ---------------------------------------------------------------------------

function ensureDataDir(): void {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
}

function loadFromDisk(): void {
  ensureDataDir();
  if (!fs.existsSync(FILE)) {
    conditions = [];
    return;
  }
  try {
    const raw = fs.readFileSync(FILE, 'utf-8');
    conditions = JSON.parse(raw) as Condition[];
    claimLegacy();
  } catch {
    console.warn('[conditionStore] corrupt conditions.json — starting empty');
    conditions = [];
  }
}

/**
 * Conditions saved before accounts existed have no owner. They go to the owner admin
 * (ADMIN_EMAILS); until that account exists they stay unowned and never fire.
 */
export function claimLegacy(): void {
  if (!conditions.some((c) => c.userId == null)) return;
  let owner: number | null = null;
  try { owner = getOwnerUserId(); } catch { /* identity DB not ready */ }
  if (owner == null) {
    console.warn('[conditionStore] conditions without an owner are on hold until an ADMIN_EMAILS account signs up');
    return;
  }
  for (const c of conditions) if (c.userId == null) c.userId = owner;
  scheduleSave();
}

function scheduleSave(): void {
  if (writeTimer) clearTimeout(writeTimer);
  writeTimer = setTimeout(() => {
    ensureDataDir();
    fs.writeFileSync(FILE, JSON.stringify(conditions, null, 2));
    writeTimer = null;
  }, DEBOUNCE_MS);
}

/** Force an immediate write (call on shutdown). */
export function flushSync(): void {
  if (writeTimer) clearTimeout(writeTimer);
  ensureDataDir();
  fs.writeFileSync(FILE, JSON.stringify(conditions, null, 2));
}

// ---------------------------------------------------------------------------
// ID generation
// ---------------------------------------------------------------------------

let counter = 0;
function nextId(): string {
  counter++;
  return `cond_${Date.now()}_${counter}`;
}

// ---------------------------------------------------------------------------
// CRUD
// ---------------------------------------------------------------------------

export function getAll(): Condition[] {
  return conditions;
}

export function getById(id: string): Condition | undefined {
  return conditions.find((c) => c.id === id);
}

export function getForUser(userId: number): Condition[] {
  return conditions.filter((c) => c.userId === userId);
}

/** The user's condition, or undefined when it doesn't exist or belongs to someone else. */
export function getOwned(id: string, userId: number): Condition | undefined {
  const c = getById(id);
  return c && c.userId === userId ? c : undefined;
}

export function countForUser(userId: number): number {
  return conditions.reduce((n, c) => n + (c.userId === userId ? 1 : 0), 0);
}

/** Armed conditions that have an owner (unowned legacy ones never fire). */
export function getArmed(): Condition[] {
  return conditions.filter((c) => c.status === 'armed' && c.userId != null);
}

export function create(input: CreateConditionInput, userId: number): Condition {
  const now = new Date().toISOString();
  const condition: Condition = {
    ...input,
    userId,
    id: nextId(),
    status: 'armed',
    createdAt: now,
    updatedAt: now,
  };
  conditions.push(condition);
  scheduleSave();
  return condition;
}

export function update(id: string, patch: PatchConditionInput): Condition | null {
  const idx = conditions.findIndex((c) => c.id === id);
  if (idx === -1) return null;
  conditions[idx] = {
    ...conditions[idx],
    ...patch,
    updatedAt: new Date().toISOString(),
  };
  scheduleSave();
  return conditions[idx];
}

export function setStatus(
  id: string,
  status: Condition['status'],
  extra?: Partial<Pick<Condition, 'triggeredAt' | 'triggeredOrderId' | 'errorMessage'>>,
): Condition | null {
  const idx = conditions.findIndex((c) => c.id === id);
  if (idx === -1) return null;
  conditions[idx] = {
    ...conditions[idx],
    status,
    ...extra,
    updatedAt: new Date().toISOString(),
  };
  scheduleSave();
  return conditions[idx];
}

export function remove(id: string): boolean {
  const before = conditions.length;
  conditions = conditions.filter((c) => c.id !== id);
  if (conditions.length < before) {
    scheduleSave();
    return true;
  }
  return false;
}

// ---------------------------------------------------------------------------
// Init
// ---------------------------------------------------------------------------

loadFromDisk();
