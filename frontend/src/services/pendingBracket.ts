/**
 * The app's side of a TopstepX bracket. The server places the targets and runs the rules once the
 * entry fills (backend/src/services/bracketEngine.ts). Until then the app keeps the bracket it sent,
 * so a leg moved or removed on the chart still reaches the server.
 * Docs: docs/shared/bracket-engine/.
 */
import { orderService, type PlacedOrder } from './orderService';
import type { Contract } from './marketDataService';
import type { RealtimeOrder } from './realtimeService';
import { useStore } from '../store/useStore';
import type { BracketConfig } from '../types/bracket';
import { OrderStatus } from '../types/enums';
import { priceToPoints, getTicksPerPoint } from '../utils/instrument';
import { isDecimalSized } from '../utils/sizing';
import { showToast, errorMessage } from '../utils/toast';

export interface ManagedBracket {
  config: BracketConfig;
  contract: { tickSize: number; ticksPerPoint: number };
  /** Copy trading: the main account's entry order this one copies. */
  follows?: string;
}

/** What to add to an entry order whose bracket the server has to manage. */
export function bracketPlan(config: BracketConfig, contract: Contract): { managedBracket?: ManagedBracket } {
  if (isDecimalSized(contract)) return {}; // CFD and crypto brokers get theirs with the order
  return { managedBracket: { config, contract: { tickSize: contract.tickSize, ticksPerPoint: getTicksPerPoint(contract) } } };
}

interface Held {
  config: BracketConfig;
  /** Unset while the entry is still being sent. */
  accountId?: string;
  orderId?: string;
}

const STORAGE_KEY = 'pending-bracket';

function readHeld(): Held | null {
  try {
    return JSON.parse(sessionStorage.getItem(STORAGE_KEY) ?? 'null') as Held | null;
  } catch {
    return null;
  }
}

class PendingBracket {
  private held: Held | null = readHeld();
  private sentAs: BracketConfig | null = null;

  /** Call BEFORE sending the entry, so a leg moved while it is on its way isn't lost. */
  arm(config: BracketConfig): void {
    this.sentAs = config;
    this.hold({ config });
  }

  /** Call with the broker's reply to the entry. */
  confirm(accountId: string, placed: PlacedOrder): void {
    if (!this.held) return;
    if (!placed.bracketManaged) {
      this.clear();
      showToast('error', 'Take profits will not be placed',
        'The server did not take the bracket. Place your targets manually.', null);
      return;
    }
    const moved = this.held.config !== this.sentAs;
    this.hold({ ...this.held, accountId, orderId: placed.orderId });
    if (moved) this.send();
  }

  clear(): void {
    this.hold(null);
  }

  /** The entry filled or went away: there is nothing left to edit. */
  onOrderEvent(order: RealtimeOrder): void {
    if (this.held?.orderId !== order.id) return;
    if (order.status === OrderStatus.Working || order.status === OrderStatus.Pending
      || order.status === OrderStatus.Suspended) return;
    this.clear();
  }

  update(updater: (config: BracketConfig) => BracketConfig): void {
    if (!this.held) return;
    this.hold({ ...this.held, config: updater(this.held.config) });
    this.send();
  }

  /** The user cancelled a Suspended bracket leg from the chart. */
  handleLegCancel(isSl: boolean, tpIndex: number | null): void {
    const st = useStore.getState();
    const bi = st.pendingBracketInfo;
    if (isSl) {
      this.update((cfg) => ({ ...cfg, stopLoss: { ...cfg.stopLoss, points: 0 } }));
      if (bi) st.setPendingBracketInfo({ ...bi, slPrice: null });
    } else if (tpIndex != null && tpIndex >= 0) {
      this.update((cfg) => ({ ...cfg, takeProfits: cfg.takeProfits.filter((_, i) => i !== tpIndex) }));
      if (bi) {
        st.setPendingBracketInfo({
          ...bi,
          tpPrices: bi.tpPrices.filter((_, i) => i !== tpIndex),
          tpSizes: bi.tpSizes.filter((_, i) => i !== tpIndex),
        });
      }
    }
  }

  /** The user dragged a Suspended bracket leg to a new price. */
  handleLegModify(newPrice: number, isSl: boolean, tpIndex: number | null, contract: Contract): void {
    const st = useStore.getState();
    const bi = st.pendingBracketInfo;
    if (!bi) return;
    const tpp = getTicksPerPoint(contract);
    const points = Math.max(1 / tpp, Math.round(priceToPoints(Math.abs(newPrice - bi.entryPrice), contract) * tpp) / tpp);
    if (isSl) {
      st.setPendingBracketInfo({ ...bi, slPrice: newPrice });
      this.update((cfg) => ({ ...cfg, stopLoss: { ...cfg.stopLoss, points } }));
    } else if (tpIndex != null && tpIndex >= 0) {
      const tpPrices = [...bi.tpPrices];
      tpPrices[tpIndex] = newPrice;
      st.setPendingBracketInfo({ ...bi, tpPrices });
      this.update((cfg) => ({
        ...cfg,
        takeProfits: cfg.takeProfits.map((tp, i) => (i === tpIndex ? { ...tp, points } : tp)),
      }));
    }
  }

  private hold(next: Held | null): void {
    this.held = next;
    try {
      if (next) sessionStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      else sessionStorage.removeItem(STORAGE_KEY);
    } catch { /* storage unavailable: only lost on refresh */ }
  }

  private send(): void {
    const { accountId, orderId, config } = this.held ?? {};
    if (!accountId || !orderId || !config) return;
    orderService.updateBracketPlan(accountId, orderId, config).catch((err) => {
      showToast('warning', 'Bracket change not saved', errorMessage(err));
    });
  }
}

export const pendingBracket = new PendingBracket();
