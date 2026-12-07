/**
 * Server-side bracket engine (TopstepX): what happens after an entry fills, with or without the
 * app open. Places the targets, shrinks the stop as they fill, runs the preset's rules and cancels
 * leftovers. The stop itself goes to the broker with the entry.
 *
 * Mirrors frontend/src/services/bracketEngine.ts. Docs: docs/shared/bracket-engine/.
 *
 * Usage (see routes/orderRoutes.ts): arm() before sending the entry, then confirm() with its
 * order id, or abort() if it was refused.
 */
import { randomUUID } from 'crypto';
import { getAdapterForAccount, userIdOfConnectionKey } from '../adapters/registry';
import { realtimeService, type RealtimeOrder, type RealtimePosition } from './realtimeService';
import { readSessions, writeSessions } from './bracketStore';
import * as eventsService from './eventsService';
import { OrderType, OrderSide } from '../types/enums';
import type { BracketSession, BracketTarget, BracketConfig, ConditionAction, ManagedBracket } from '../types/bracket';
import { pointsToPrice, priceToPoints, roundToTick } from '../utils/instrument';
import { retryAsync } from '../utils/retry';
import { debugLog } from '../utils/debugLog';

// ProjectX gateway order statuses (mirrors frontend/src/types/enums.ts)
const Status = { Working: 1, Filled: 2, Cancelled: 3, Rejected: 4, Expired: 5 } as const;
const GONE: number[] = [Status.Cancelled, Status.Rejected, Status.Expired];

export const BRACKET_TIMING = {
  /** How long to wait for the broker's stop to show up after the fill. */
  stopDiscoveryMs: 3_000,
  /** The gateway recalculates bracket prices on fill; correct a moved stop after that. */
  stopCorrectionMs: 500,
  /** Wait before checking again after a failed catch-up. */
  resumeRetryMs: 30_000,
};

interface GatewayReply { success?: boolean; errorMessage?: string; orderId?: string | number }
interface GatewayOrder { id: string | number; contractId: string; side: number; type: number; size: number; status?: number }
interface GatewayTrade { orderId: string | number; contractId?: string; side: number; price: number; size: number; voided?: boolean }

export interface ArmParams {
  userId: number;
  accountId: string;
  contractId: string;
  entrySide: OrderSide;
  entrySize: number;
  plan: ManagedBracket;
  sentStopTicks?: number;
}

/** Throws on a refusal the gateway reports inside a successful reply. */
async function accepted(call: Promise<unknown>): Promise<GatewayReply> {
  const reply = (await call) as GatewayReply;
  if (reply?.success === false) throw new Error(reply.errorMessage || 'Gateway returned success=false');
  return reply;
}

/** Target sizes that add up to the entry size, never more. */
function targetsFor(config: BracketConfig, entrySize: number): BracketTarget[] {
  const tps = [...config.takeProfits].sort((a, b) => a.points - b.points);
  const total = tps.reduce((sum, tp) => sum + tp.size, 0);
  let sizes: number[];
  if (total === entrySize) {
    sizes = tps.map((tp) => tp.size);
  } else if (total === 0) {
    const each = Math.floor(entrySize / tps.length);
    let rest = entrySize - each * tps.length;
    sizes = tps.map(() => each + (rest-- > 0 ? 1 : 0));
  } else {
    sizes = tps.map((tp) => Math.max(1, Math.floor(tp.size * (entrySize / total))));
    const diff = entrySize - sizes.reduce((sum, s) => sum + s, 0);
    if (diff !== 0) sizes[sizes.length - 1] = Math.max(1, sizes[sizes.length - 1] + diff);
  }
  // More targets than contracts: the extra ones would open a position the other way
  let left = entrySize;
  return tps.map((tp, i) => {
    const size = Math.min(sizes[i], left);
    left -= size;
    return { points: tp.points, size, orderId: null, filled: false };
  });
}

class BracketEngine {
  private sessions = new Map<string, BracketSession>();
  /** One piece of work at a time per bracket, so events are handled in the order they came. */
  private queues = new Map<string, Promise<void>>();
  /** Stop orders seen on the account that may be the broker's stop for a bracket. */
  private seenStops = new Map<string, Set<string>>();
  /** Order events that arrived while the entry was still being sent. */
  private buffered = new Map<string, RealtimeOrder[]>();
  private quoted = new Set<string>();
  private listening = false;
  private loaded = false;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;

  // ── Public ────────────────────────────────────────────────────────────────

  arm(p: ArmParams): string {
    this.load();
    const id = randomUUID();
    const { config, contract } = p.plan;
    this.sessions.set(id, {
      id, userId: p.userId, accountId: p.accountId, contractId: p.contractId,
      entrySide: p.entrySide, entrySize: p.entrySize, config, contract,
      sentStopPoints: p.sentStopTicks ? Math.abs(p.sentStopTicks) / contract.ticksPerPoint : 0,
      createdAt: new Date().toISOString(),
      follows: p.plan.follows,
      phase: 'placing', entryOrderId: null, entryPrice: 0, stopOrderId: null, awaitingStop: false,
      targets: [], firedConditions: [], pendingActions: [],
    });
    this.buffered.set(id, []);
    this.listen();
    realtimeService.subscribeUserEvents(p.accountId);
    return id;
  }

  confirm(id: string, entryOrderId: string): void {
    const session = this.sessions.get(id);
    if (!session) return;
    session.phase = 'waiting';
    session.entryOrderId = entryOrderId;
    this.save();
    debugLog.log('brackets:armed', { id, entryOrderId, size: session.entrySize, config: session.config });
    const early = this.buffered.get(id) ?? [];
    this.buffered.delete(id);
    for (const order of early) this.run(session, () => this.onOrder(session, order));
  }

  abort(id: string): void {
    const session = this.sessions.get(id);
    if (session) this.end(session, 'entry refused');
  }

  /** The user moved or removed a leg before the entry filled. False once it has. */
  updatePlan(userId: number, accountId: string, entryOrderId: string, config: BracketConfig): boolean {
    const session = [...this.sessions.values()].find((s) =>
      s.userId === userId && s.accountId === accountId && s.entryOrderId === entryOrderId && s.phase === 'waiting');
    if (!session) return false;
    for (const s of [session, ...this.followers(session)]) {
      if (s.phase === 'waiting') s.config = config;
    }
    this.save();
    return true;
  }

  /** A target moved, resized or cancelled in the app: copy trading followers get the same. */
  mirror(userId: number, accountId: string, orderId: string, change: { limitPrice?: number; size?: number } | 'cancel'): void {
    const leader = [...this.sessions.values()].find((s) =>
      s.userId === userId && s.accountId === accountId && s.targets.some((t) => t.orderId === orderId));
    if (!leader) return;
    const index = leader.targets.findIndex((t) => t.orderId === orderId);
    for (const follower of this.followers(leader)) {
      this.run(follower, async () => {
        const target = follower.targets[index];
        if (!target?.orderId || target.filled) return;
        const ref = { accountId: follower.accountId, orderId: target.orderId };
        const orders = this.adapter(follower).orders;
        await accepted(change === 'cancel' ? orders.cancel(ref) : orders.modify({ ...ref, ...change }))
          .catch((err) => this.notify(follower, 'warning', 'Copy to follower failed', String(err)));
      });
    }
  }

  /**
   * Catch up on what happened while nothing was listening: after a restart, a new sign-in or a
   * dropped connection.
   */
  resume(userId: number): void {
    this.load();
    const mine = [...this.sessions.values()].filter((s) => s.userId === userId && s.phase !== 'placing');
    if (mine.length === 0) return;
    this.listen();
    for (const session of mine) {
      realtimeService.subscribeUserEvents(session.accountId);
      this.watchPrice(session);
      this.run(session, () => this.catchUp(session));
    }
  }

  /** Users with brackets still being managed. */
  usersWaiting(): number[] {
    this.load();
    return [...new Set([...this.sessions.values()].map((s) => s.userId))];
  }

  sessionCount(): number {
    return this.sessions.size;
  }

  /** Resolves once all work started so far is done. */
  async idle(): Promise<void> {
    await Promise.all(this.queues.values());
  }

  /** Drops everything held in memory; what is on disk stays. */
  reset(): void {
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = null;
    for (const contractId of this.quoted) realtimeService.unsubscribeQuotes(contractId);
    this.quoted.clear();
    this.sessions.clear();
    this.queues.clear();
    this.seenStops.clear();
    this.buffered.clear();
    this.loaded = false;
  }

  // ── Plumbing ──────────────────────────────────────────────────────────────

  private followers(leader: BracketSession): BracketSession[] {
    return [...this.sessions.values()].filter((s) => s.userId === leader.userId && s.follows === leader.entryOrderId);
  }

  private load(): void {
    if (this.loaded) return;
    this.loaded = true;
    for (const session of readSessions()) this.sessions.set(session.id, session);
  }

  private save(): void {
    writeSessions([...this.sessions.values()].filter((s) => s.phase !== 'placing'));
  }

  private run(session: BracketSession, work: () => Promise<void> | void): void {
    const next = (this.queues.get(session.id) ?? Promise.resolve())
      .then(async () => { if (this.sessions.has(session.id)) await work(); })
      .catch((err) => {
        debugLog.log('brackets:error', { id: session.id, error: String(err) });
        this.notify(session, 'error', 'Bracket error', `Check your open orders. ${String(err)}`);
      });
    this.queues.set(session.id, next);
  }

  private end(session: BracketSession, why: string): void {
    this.sessions.delete(session.id);
    this.seenStops.delete(session.id);
    this.buffered.delete(session.id);
    const { contractId } = session;
    if (this.quoted.has(contractId) && ![...this.sessions.values()].some((s) => s.contractId === contractId)) {
      this.quoted.delete(contractId);
      realtimeService.unsubscribeQuotes(contractId);
    }
    this.save();
    debugLog.log('brackets:ended', { id: session.id, why });
  }

  private notify(session: BracketSession, level: 'warning' | 'error', title: string, message: string, sticky = false): void {
    eventsService.sendOrHold(session.userId, { type: 'bracketNotice', level, title, message, sticky });
  }

  private adapter(session: BracketSession) {
    return getAdapterForAccount(session.userId, session.accountId);
  }

  private listen(): void {
    if (this.listening) return;
    this.listening = true;
    realtimeService.on('order', (order: RealtimeOrder) => this.dispatchOrder(order));
    realtimeService.on('position', (position: RealtimePosition) => this.dispatchPosition(position));
    realtimeService.on('quote', (contractId: string, quote: { lastPrice?: number }) => this.onPrice(contractId, quote?.lastPrice));
    realtimeService.on('tick', (contractId: string, trades: { price?: number }[]) => {
      for (const trade of trades) this.onPrice(contractId, trade?.price);
    });
    realtimeService.on('userReconnected', (connectionKey: string) => {
      const userId = userIdOfConnectionKey(connectionKey);
      if (userId != null) this.resume(userId);
    });
  }

  private watchPrice(session: BracketSession): void {
    if (session.phase !== 'open' || this.quoted.has(session.contractId)) return;
    if (!session.config.conditions.some((c) => c.trigger.kind === 'profitReached')) return;
    this.quoted.add(session.contractId);
    realtimeService.subscribeQuotes(session.contractId);
  }

  private matches(session: BracketSession, event: { accountId: string; contractId: string }): boolean {
    return session.accountId === String(event.accountId) && session.contractId === String(event.contractId);
  }

  private dispatchOrder(order: RealtimeOrder): void {
    for (const session of this.sessions.values()) {
      if (!this.matches(session, order)) continue;
      if (this.couldBeStop(session, order)) {
        const seen = this.seenStops.get(session.id) ?? new Set<string>();
        this.seenStops.set(session.id, seen.add(String(order.id)));
      }
      if (session.phase === 'placing') this.buffered.get(session.id)?.push(order);
      else this.run(session, () => this.onOrder(session, order));
    }
  }

  private dispatchPosition(position: RealtimePosition): void {
    if (position.size !== 0) return;
    for (const session of this.sessions.values()) {
      if (!this.matches(session, position)) continue;
      this.run(session, async () => {
        if (session.phase !== 'open') return; // still waiting for its entry
        await this.cancelOrders(session, this.ownOrders(session));
        this.end(session, 'position closed');
      });
    }
  }

  // ── The stop order ────────────────────────────────────────────────────────

  private couldBeStop(session: BracketSession, order: GatewayOrder): boolean {
    return order.side !== session.entrySide
      && (order.type === OrderType.Stop || order.type === OrderType.TrailingStop)
      && order.size === session.entrySize
      && !GONE.includes(order.status ?? Status.Working);
  }

  /** The broker's stop among the candidates: not another bracket's, and not older than the entry. */
  private pickStop(session: BracketSession, ids: Iterable<string>): string | null {
    const taken = new Set([...this.sessions.values()].map((s) => s.stopOrderId));
    const entry = Number(session.entryOrderId);
    const free = [...ids].filter((id) => !taken.has(id) && !(Number(id) < entry));
    return free.sort((a, b) => Number(a) - Number(b))[0] ?? null;
  }

  private async findStop(session: BracketSession): Promise<string | null> {
    const seen = this.pickStop(session, this.seenStops.get(session.id) ?? []);
    if (seen) return seen;
    const open = await this.openOrders(session).catch(() => []);
    return this.pickStop(session, open
      .filter((o) => String(o.contractId) === session.contractId && this.couldBeStop(session, o))
      .map((o) => String(o.id)));
  }

  private adoptStop(session: BracketSession, orderId: string): void {
    session.stopOrderId = orderId;
    session.awaitingStop = false;
    this.save();

    // A stop dragged before the fill: the broker places it where it was first sent
    const { points } = session.config.stopLoss;
    if (session.sentStopPoints > 0 && Math.abs(points - session.sentStopPoints) > 1e-9) {
      setTimeout(() => this.run(session, async () => {
        if (session.firedConditions.length === 0) await this.moveStop(session, -points);
      }), BRACKET_TIMING.stopCorrectionMs);
    }

    const waiting = session.pendingActions.splice(0);
    for (const action of waiting) this.run(session, () => this.execute(session, action));
  }

  /** Moves the stop to `points` from the entry, positive being in profit. */
  private async moveStop(session: BracketSession, points: number): Promise<void> {
    if (!session.stopOrderId) return;
    const direction = session.entrySide === OrderSide.Buy ? 1 : -1;
    await accepted(this.adapter(session).orders.modify({
      accountId: session.accountId,
      orderId: session.stopOrderId,
      stopPrice: roundToTick(session.entryPrice + direction * pointsToPrice(points, session.contract), session.contract.tickSize),
    }));
  }

  private async resizeStop(session: BracketSession): Promise<void> {
    const filled = session.targets.reduce((sum, t) => sum + (t.filled ? t.size : 0), 0);
    const size = session.entrySize - filled;
    const orderId = session.stopOrderId;
    if (!orderId || size <= 0) return;
    await retryAsync(() => accepted(this.adapter(session).orders.modify({ accountId: session.accountId, orderId, size })), {
      maxAttempts: 2,
      baseDelay: 300,
    }).catch((err) => this.notify(session, 'warning', 'SL size sync failed',
      `SL may not match position size (expected ${size}). ${String(err)}`));
  }

  // ── Order events ──────────────────────────────────────────────────────────

  private async onOrder(session: BracketSession, order: RealtimeOrder): Promise<void> {
    const id = String(order.id);

    if (session.phase === 'waiting') {
      if (id !== session.entryOrderId) return;
      if (order.status === Status.Filled) await this.onEntryFilled(session, order.filledPrice);
      else if (GONE.includes(order.status)) this.end(session, 'entry cancelled');
      return;
    }

    if (session.awaitingStop && this.couldBeStop(session, order)) {
      const stop = this.pickStop(session, [id]);
      if (stop) this.adoptStop(session, stop);
    }

    if (id === session.stopOrderId) {
      if (order.status === Status.Filled) {
        await this.cancelOrders(session, this.ownTargets(session));
        this.end(session, 'stop filled');
      } else if (GONE.includes(order.status)) {
        session.stopOrderId = null;
        this.save();
      }
      return;
    }

    const index = session.targets.findIndex((t) => t.orderId === id);
    const target = session.targets[index];
    if (!target || target.filled) return;

    if (order.status === Status.Filled) await this.onTargetFilled(session, index);
    else if (GONE.includes(order.status)) {
      target.orderId = null;
      this.save();
    } else if (order.size > 0 && order.size !== target.size) {
      target.size = order.size; // resized on the chart
      this.save();
    }
  }

  private async onEntryFilled(session: BracketSession, reported: number | undefined): Promise<void> {
    // Targets priced off a missing fill price would execute at once, so look it up instead
    const price = reported && reported > 0 ? reported : await this.fillPrice(session);
    if (!price) {
      this.notify(session, 'error', 'Take profits not placed',
        'The entry filled but its price is unknown. Place your targets manually.', true);
      this.end(session, 'no fill price');
      return;
    }

    session.phase = 'open';
    session.entryPrice = price;
    session.targets = targetsFor(session.config, session.entrySize);
    this.save();
    this.watchPrice(session);
    debugLog.log('brackets:entryFilled', { id: session.id, price });

    const asked = session.config.takeProfits.reduce((sum, tp) => sum + tp.size, 0);
    if (session.targets.length > 0 && asked !== session.entrySize) {
      this.notify(session, 'warning', 'TP sizes adjusted to match order size',
        `Total TP contracts (${asked}) normalized to entry size (${session.entrySize}).`);
    }

    await this.protect(session);
    await Promise.all(session.targets.map((target, i) => this.placeTarget(session, target, i)));
  }

  /** Tracks the broker's stop, or places one when none went with the entry. */
  private async protect(session: BracketSession): Promise<void> {
    const { points, type } = session.config.stopLoss;
    if (points <= 0) return;

    if (session.sentStopPoints > 0) {
      const found = await this.findStop(session);
      if (found) return this.adoptStop(session, found);
      session.awaitingStop = true;
      this.save();
      setTimeout(() => this.run(session, async () => {
        if (!session.awaitingStop) return;
        const late = await this.findStop(session);
        if (late) return this.adoptStop(session, late);
        this.notify(session, 'warning', 'Could not track native SL order',
          'SL is live but auto-resize on TP fills may not work. Check orders.');
      }), BRACKET_TIMING.stopDiscoveryMs);
      return;
    }

    if (points < 1) return;
    const direction = session.entrySide === OrderSide.Buy ? 1 : -1;
    try {
      const reply = await retryAsync(() => accepted(this.adapter(session).orders.place({
        accountId: session.accountId,
        contractId: session.contractId,
        type: type === 'TrailingStop' ? OrderType.TrailingStop : OrderType.Stop,
        side: session.entrySide === OrderSide.Buy ? OrderSide.Sell : OrderSide.Buy,
        size: session.entrySize,
        stopPrice: roundToTick(session.entryPrice - direction * pointsToPrice(points, session.contract), session.contract.tickSize),
      })), { maxAttempts: 3, baseDelay: 500 });
      if (reply.orderId != null) this.adoptStop(session, String(reply.orderId));
    } catch (err) {
      this.notify(session, 'error', 'CRITICAL: Stop Loss placement failed',
        `Position is UNPROTECTED. Place an SL manually immediately. ${String(err)}`, true);
    }
  }

  private async placeTarget(session: BracketSession, target: BracketTarget, index: number): Promise<void> {
    if (target.size <= 0) return;
    const direction = session.entrySide === OrderSide.Buy ? 1 : -1;
    const limitPrice = roundToTick(
      session.entryPrice + direction * pointsToPrice(target.points, session.contract), session.contract.tickSize);
    try {
      const reply = await retryAsync(() => accepted(this.adapter(session).orders.place({
        accountId: session.accountId,
        contractId: session.contractId,
        type: OrderType.Limit,
        side: session.entrySide === OrderSide.Buy ? OrderSide.Sell : OrderSide.Buy,
        size: target.size,
        limitPrice,
      })), { maxAttempts: 2, baseDelay: 300 });
      if (reply.orderId != null) {
        target.orderId = String(reply.orderId);
        this.save();
      }
    } catch (err) {
      this.notify(session, 'error', `Take Profit ${index + 1} placement failed`, `${target.size} contract(s) — ${String(err)}`);
    }
  }

  private async onTargetFilled(session: BracketSession, index: number): Promise<void> {
    session.targets[index].filled = true;
    this.save();
    await this.resizeStop(session);

    for (const condition of session.config.conditions) {
      if (condition.trigger.kind !== 'tpFilled' || condition.trigger.tpIndex !== index) continue;
      if (session.firedConditions.includes(condition.id)) continue;
      session.firedConditions.push(condition.id);
      this.save();
      await this.execute(session, condition.action);
    }

    if (session.targets.every((t) => t.filled || t.size <= 0)) this.end(session, 'all targets filled');
  }

  // ── Rules ─────────────────────────────────────────────────────────────────

  private onPrice(contractId: string, price: number | undefined): void {
    if (!price || !(price > 0)) return;
    for (const session of this.sessions.values()) {
      if (session.phase !== 'open' || session.contractId !== String(contractId)) continue;
      const gain = session.entrySide === OrderSide.Buy ? price - session.entryPrice : session.entryPrice - price;
      const profit = priceToPoints(gain, session.contract);
      for (const { id, trigger, action } of session.config.conditions) {
        if (trigger.kind !== 'profitReached' || profit < trigger.points || session.firedConditions.includes(id)) continue;
        session.firedConditions.push(id);
        this.save();
        this.run(session, () => this.execute(session, action));
      }
    }
  }

  private async execute(session: BracketSession, action: ConditionAction): Promise<void> {
    if (!session.stopOrderId && action.kind !== 'cancelRemainingTPs') {
      session.pendingActions.push(action);
      this.save();
      return;
    }
    try {
      if (action.kind === 'cancelRemainingTPs') await this.cancelOrders(session, this.ownTargets(session));
      else if (action.kind === 'moveSLToBreakeven') await this.moveStop(session, 0);
      else if (action.kind === 'moveSLToTP') {
        const target = session.config.takeProfits[action.tpIndex];
        if (target) await this.moveStop(session, target.points);
      } else await this.moveStop(session, action.points);
    } catch (err) {
      this.notify(session, 'error', 'Bracket rule failed', `${action.kind}: ${String(err)}`);
    }
  }

  // ── Cancelling ────────────────────────────────────────────────────────────

  private ownTargets(session: BracketSession): string[] {
    return session.targets.flatMap((t) => (!t.filled && t.orderId ? [t.orderId] : []));
  }

  private ownOrders(session: BracketSession): string[] {
    return [...(session.stopOrderId ? [session.stopOrderId] : []), ...this.ownTargets(session)];
  }

  private async openOrders(session: BracketSession): Promise<GatewayOrder[]> {
    const reply = await accepted(this.adapter(session).orders.searchOpen(session.accountId)) as { orders?: GatewayOrder[] };
    return reply.orders ?? [];
  }

  private async cancelOrders(session: BracketSession, ids: string[]): Promise<void> {
    if (ids.length === 0) return;
    // The broker often cancels these itself; only ask for the ones still there
    const open = await this.openOrders(session).then((list) => new Set(list.map((o) => String(o.id)))).catch(() => null);
    await Promise.all(ids.filter((id) => !open || open.has(id)).map((orderId) =>
      accepted(this.adapter(session).orders.cancel({ accountId: session.accountId, orderId })).catch((err) =>
        this.notify(session, 'warning', `Failed to cancel order #${orderId}`, `Check open orders. ${String(err)}`))));
  }

  // ── Catching up ───────────────────────────────────────────────────────────

  private async trades(session: BracketSession): Promise<GatewayTrade[]> {
    const reply = await accepted(this.adapter(session).trades.search({
      accountId: session.accountId,
      startTimestamp: session.createdAt,
    })) as { trades?: GatewayTrade[] };
    return (reply.trades ?? []).filter((t) => !t.voided);
  }

  private async fillPrice(session: BracketSession): Promise<number> {
    const fills = (await this.trades(session).catch(() => [])).filter((t) => String(t.orderId) === session.entryOrderId);
    const size = fills.reduce((sum, t) => sum + t.size, 0);
    return size > 0 ? fills.reduce((sum, t) => sum + t.price * t.size, 0) / size : 0;
  }

  private async catchUp(session: BracketSession): Promise<void> {
    let open: Set<string>;
    let trades: GatewayTrade[];
    let flat: boolean;
    try {
      open = new Set((await this.openOrders(session)).map((o) => String(o.id)));
      trades = await this.trades(session);
      const reply = await accepted(this.adapter(session).positions.searchOpen(session.accountId)) as
        { positions?: { contractId: string; size: number }[] };
      flat = !(reply.positions ?? []).some((p) => String(p.contractId) === session.contractId && p.size > 0);
    } catch (err) {
      debugLog.log('brackets:catchUpFailed', { id: session.id, error: String(err) });
      this.retryResume(session.userId);
      return; // never act on a partial picture
    }
    const filled = (orderId: string | null) => trades.some((t) => String(t.orderId) === orderId);

    if (session.phase === 'waiting') {
      if (open.has(session.entryOrderId!)) return;
      // Cancelled, or cancelled part-way: as when that is seen live, nothing more is placed
      const got = trades.filter((t) => String(t.orderId) === session.entryOrderId).reduce((sum, t) => sum + t.size, 0);
      if (got < session.entrySize) return this.end(session, 'entry gone while away');
    }

    // An empty position list alone isn't proof: the stop is only cancelled when the closing
    // trades are there too.
    const closed = trades
      .filter((t) => (t.contractId == null || t.contractId === session.contractId) && t.side !== session.entrySide)
      .reduce((sum, t) => sum + t.size, 0);
    if (flat && closed >= session.entrySize) {
      await this.cancelOrders(session, this.ownOrders(session));
      return this.end(session, 'closed while away');
    }

    if (session.phase === 'waiting') {
      if (!flat) await this.onEntryFilled(session, await this.fillPrice(session));
      return;
    }

    if (session.stopOrderId && !open.has(session.stopOrderId)) {
      if (filled(session.stopOrderId)) {
        await this.cancelOrders(session, this.ownTargets(session));
        return this.end(session, 'stop filled while away');
      }
      session.stopOrderId = null;
      this.save();
    }

    if (session.awaitingStop) {
      const found = await this.findStop(session);
      if (found) this.adoptStop(session, found);
    }

    for (const [index, target] of session.targets.entries()) {
      if (target.filled || target.size <= 0) continue;
      if (!target.orderId) {
        this.notify(session, 'warning', `Take Profit ${index + 1} is missing`, 'Check your open orders.');
      } else if (!open.has(target.orderId)) {
        if (filled(target.orderId)) await this.onTargetFilled(session, index);
        else target.orderId = null;
        if (!this.sessions.has(session.id)) return;
      }
    }
    this.save();
  }

  private retryResume(userId: number): void {
    if (this.retryTimer) return;
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      this.resume(userId);
    }, BRACKET_TIMING.resumeRetryMs);
    this.retryTimer.unref?.();
  }
}

export const bracketEngine = new BracketEngine();
