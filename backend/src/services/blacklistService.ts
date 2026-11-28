import * as fs from 'fs/promises';
import * as path from 'path';
import { getOwnerUserId } from '../identity/admin';

/**
 * Symbols each user has blocked themselves from trading. Stored per app user;
 * the pre-accounts single list is handed to the owner admin.
 */
const DATA_DIR = path.resolve(__dirname, '../../data');
const BLACKLIST_FILE = path.join(DATA_DIR, 'blacklist.json');

export interface BlacklistData {
  global: string[];
  accounts: Record<string, string[]>;
}

const EMPTY: BlacklistData = { global: [], accounts: {} };

/** userId (as string) → that user's blacklist */
let cache: Record<string, BlacklistData> | null = null;

function rootSymbol(name: string): string {
  return name.replace(/[A-Z]\d+$/i, '').toUpperCase();
}

function normalise(raw: unknown): BlacklistData {
  if (Array.isArray(raw)) return { global: raw as string[], accounts: {} };
  const r = (raw ?? {}) as Partial<BlacklistData>;
  return { global: r.global ?? [], accounts: r.accounts ?? {} };
}

async function load(): Promise<Record<string, BlacklistData>> {
  if (cache !== null) return cache;
  let parsed: unknown = null;
  try { parsed = JSON.parse(await fs.readFile(BLACKLIST_FILE, 'utf-8')); } catch { /* none yet */ }

  if (parsed && typeof parsed === 'object' && !Array.isArray(parsed) && 'users' in parsed) {
    const users = (parsed as { users: Record<string, unknown> }).users ?? {};
    cache = Object.fromEntries(Object.entries(users).map(([k, v]) => [k, normalise(v)]));
  } else if (parsed) {
    // Old single-user format → owner admin (kept aside until that account exists)
    const owner = getOwnerUserId();
    cache = owner != null ? { [String(owner)]: normalise(parsed) } : {};
    if (owner != null) await persist();
  } else {
    cache = {};
  }
  return cache;
}

async function persist(): Promise<void> {
  await fs.mkdir(DATA_DIR, { recursive: true });
  await fs.writeFile(BLACKLIST_FILE, JSON.stringify({ users: cache ?? {} }), 'utf-8');
}

export async function getBlacklist(userId: number): Promise<BlacklistData> {
  return (await load())[String(userId)] ?? EMPTY;
}

export async function saveBlacklist(userId: number, data: BlacklistData): Promise<void> {
  const all = await load();
  all[String(userId)] = data;
  await persist();
}

/** Check by contract name (e.g. "NQH5" → root "NQ") and optional accountId, for one user */
export async function isBlacklisted(userId: number, contractName: string, accountId?: string): Promise<boolean> {
  const data = await getBlacklist(userId);
  const root = rootSymbol(contractName);
  if (data.global.includes(root)) return true;
  if (accountId && data.accounts[accountId]?.includes(root)) return true;
  return false;
}
