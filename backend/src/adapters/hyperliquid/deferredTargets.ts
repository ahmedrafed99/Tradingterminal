/**
 * Several take profits on one entry. Hyperliquid only accepts one target together with an
 * order, so the server holds the others back and sends them once the entry has filled.
 * What it is waiting for is saved to disk, so a server restart doesn't lose it.
 * (The stop loss goes in with the entry and is never held back.)
 */
import fs from 'fs';
import path from 'path';
import { OrderSide, OrderType } from '../../types/enums';
import { debugLog } from '../../utils/debugLog';
import type { HlClient, HlState } from './client';
import { getAssetSzDecimals } from './marketData';
import { openPositions } from './positions';
import type { HlIds } from './ids';

const FILE = () => process.env.HL_TARGETS_FILE ?? path.join(__dirname, '..', '..', '..', 'data', 'hl-pending-targets.json');
const CHECK_MS = 2_000;
/** Checks in a row that find the entry filled but no position (or unknown) before giving up. */
const MAX_MISSES = 15;
const ID_MARK = ':pt-';

export interface HeldTarget { n: number; price: number; size: number }

interface HeldBracket {
  /** `<network>:<wallet>` of the connection that placed it. */
  owner: string;
  coin: string;
  /** Current exchange oid of the entry (changes when the entry is modified). */
  oid: number;
  /** The oid the entry was placed with; part of the held targets' ids. */
  firstOid: number;
  side: OrderSide;
  size: number;
  targets: HeldTarget[];
  misses: number;
}

interface HlOrderStatus {
  status: 'order' | 'unknownOid';
  order?: { status: string; order: { sz: string; origSz: string } };
}

/** Sends one reduce-only take profit. */
export type SendTarget = (target: { coin: string; side: OrderSide; size: number; price: number }) => Promise<void>;

function readAll(): HeldBracket[] {
  try {
    return JSON.parse(fs.readFileSync(FILE(), 'utf8')) as HeldBracket[];
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') {
      console.error('[HL] could not read the held take profits:', err instanceof Error ? err.message : err);
    }
    return [];
  }
}

function writeAll(list: HeldBracket[]): void {
  const file = FILE();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(`${file}.tmp`, JSON.stringify(list, null, 2));
  fs.renameSync(`${file}.tmp`, file);
}

/** True when any connection has take profits waiting for an entry to fill. */
export const hasHeldTargets = () => readAll().length > 0;

export const isHeldTargetId = (orderId: string) => orderId.includes(ID_MARK);

export function createDeferredTargets(client: HlClient, state: HlState, ids: HlIds) {
  let timer: ReturnType<typeof setInterval> | null = null;
  let send: SendTarget | null = null;
  let queue: Promise<unknown> = Promise.resolve();

  const owner = () => `${state.isTestnet ? 'testnet' : 'live'}:${client.getWalletAddress().toLowerCase()}`;
  const mine = () => readAll().filter((b) => b.owner === owner());

  /** Replaces (or with null removes) one saved bracket. */
  function save(firstOid: number, next: HeldBracket | null): void {
    const me = owner();
    const list = readAll().filter((b) => !(b.owner === me && b.firstOid === firstOid));
    if (next && next.targets.length > 0) list.push(next);
    writeAll(list);
  }

  /** Runs one piece of work at a time, so a check never sees an entry half-modified. */
  function exclusive<T>(work: () => Promise<T>): Promise<T> {
    const run = queue.then(work);
    queue = run.catch(() => {});
    return run;
  }

  async function checkOne(bracket: HeldBracket): Promise<void> {
    const reply = await client.info<HlOrderStatus>({ type: 'orderStatus', user: client.getWalletAddress(), oid: bracket.oid });
    const miss = () => {
      if (++bracket.misses < MAX_MISSES) return save(bracket.firstOid, bracket);
      debugLog.log('hl:targets:dropped', { coin: bracket.coin, oid: bracket.oid, targets: bracket.targets });
      save(bracket.firstOid, null);
    };
    if (reply.status !== 'order' || !reply.order) return miss();

    const { status, order } = reply.order;
    if (status === 'open' || status === 'triggered') return;
    const filled = status === 'filled' ? parseFloat(order.origSz) : parseFloat(order.origSz) - parseFloat(order.sz);
    if (!(filled > 0)) return save(bracket.firstOid, null); // entry cancelled or refused

    const contractId = ids.contract(bracket.coin);
    const long = bracket.side === OrderSide.Buy;
    const position = (await openPositions(client, ids))
      .find((p) => p.contractId === contractId && (p.type === 1) === long);
    if (!position) return miss(); // not visible yet, or already closed again

    // A partly filled or resized entry gets its targets in the same proportion
    const factor = 10 ** await getAssetSzDecimals(client, bracket.coin);
    const ratio = Math.min(filled, position.size) / bracket.size;
    const exitSide = long ? OrderSide.Sell : OrderSide.Buy;
    for (const target of [...bracket.targets]) {
      const size = Math.floor(target.size * ratio * factor + 1e-6) / factor;
      if (size > 0) {
        try {
          await send!({ coin: bracket.coin, side: exitSide, size, price: target.price });
          debugLog.log('hl:targets:sent', { coin: bracket.coin, entry: bracket.oid, size, price: target.price });
        } catch (err) {
          debugLog.log('hl:targets:failed', { coin: bracket.coin, entry: bracket.oid, size, price: target.price, error: String(err) });
          continue; // stays listed as waiting; tried again next check
        }
      }
      bracket.targets = bracket.targets.filter((t) => t.n !== target.n);
      bracket.misses = 0;
      save(bracket.firstOid, bracket);
    }
    if (bracket.targets.length > 0) miss();
  }

  async function checkAll(): Promise<void> {
    for (const bracket of mine()) {
      try {
        await checkOne(bracket);
      } catch (err) {
        debugLog.log('hl:targets:checkError', { coin: bracket.coin, oid: bracket.oid, error: String(err) });
      }
    }
    if (mine().length === 0) stop();
  }

  let checking = false;
  function check(): Promise<void> {
    return exclusive(async () => { if (state.connected) await checkAll(); });
  }

  function start(): void {
    if (timer || !state.connected || mine().length === 0) return;
    timer = setInterval(() => {
      if (checking) return;
      checking = true;
      check().catch(() => {}).finally(() => { checking = false; });
    }, CHECK_MS);
  }

  function stop(): void {
    if (timer) clearInterval(timer);
    timer = null;
  }

  /** The bracket and target behind a held target's id, if still waiting. */
  function find(orderId: string) {
    const [head, tail] = orderId.split(ID_MARK);
    const [firstOid, n] = tail.split('-').map(Number);
    const bracket = mine().find((b) => b.firstOid === firstOid && head.endsWith(b.coin));
    return bracket && { bracket, target: bracket.targets.find((t) => t.n === n) };
  }

  return {
    start,
    stop,
    check,
    exclusive,
    /** Wired by the orders module, which knows how to build an order. */
    useSender(sender: SendTarget) { send = sender; },

    add(entry: { coin: string; oid: number; side: OrderSide; size: number; targets: { price: number; size: number }[] }): void {
      const targets = entry.targets.map((t, i) => ({ n: i + 1, price: t.price, size: t.size }));
      save(entry.oid, { ...entry, targets, firstOid: entry.oid, owner: owner(), misses: 0 });
      start();
    },

    /** The held targets, shaped like the legs of a single-target bracket. */
    orders(accountId: string) {
      return mine().flatMap((b) => b.targets.map((t) => ({
        id: `${b.coin}${ID_MARK}${b.firstOid}-${t.n}`,
        contractId: ids.contract(b.coin),
        accountId,
        side: b.side === OrderSide.Buy ? OrderSide.Sell : OrderSide.Buy,
        size: t.size,
        type: OrderType.Limit,
        limitPrice: t.price as number | undefined,
        stopPrice: undefined as number | undefined,
        status: 8, // suspended
        customTag: 'HL-TP' as string | undefined,
      })));
    },

    /** Cancelling one that is already gone is fine: it went with its entry. */
    cancel(orderId: string): Promise<void> {
      return exclusive(async () => {
        const found = find(orderId);
        if (!found?.target) return;
        const { bracket, target } = found;
        save(bracket.firstOid, { ...bracket, targets: bracket.targets.filter((t) => t !== target) });
      });
    },

    modify(orderId: string, change: { price?: number; size?: number }): Promise<void> {
      return exclusive(async () => {
        const found = find(orderId);
        if (!found?.target) throw new Error('[HL] That take profit is no longer waiting. It may just have been sent.');
        found.target.price = change.price ?? found.target.price;
        found.target.size = change.size ?? found.target.size;
        save(found.bracket.firstOid, found.bracket);
      });
    },

    /** Moves the targets still waiting for an entry along with it. Call inside `exclusive`. */
    shift(entryOid: number, moved: (price: number) => number): void {
      const bracket = mine().find((b) => b.oid === entryOid || b.firstOid === entryOid);
      if (!bracket) return;
      save(bracket.firstOid, { ...bracket, targets: bracket.targets.map((t) => ({ ...t, price: moved(t.price) })) });
    },

    /** Call inside `exclusive`, together with the modification that renamed the entry. */
    entryMoved(oldOid: number, newOid: number): void {
      const bracket = mine().find((b) => b.oid === oldOid);
      if (bracket) save(bracket.firstOid, { ...bracket, oid: newOid });
    },
  };
}

export type DeferredTargets = ReturnType<typeof createDeferredTargets>;
