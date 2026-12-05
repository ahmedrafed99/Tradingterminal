import type { Contract } from '../../services/marketDataService';
import { isDecimalSized, sizingFor, snapSize } from '../../utils/sizing';
import { minPoints } from '../../utils/instrument';
import { amountForSize, isAmountSized, withAmountSize, type SizeUnit } from '../../utils/amountSizing';
import type { Order } from '../../services/orderService';
import type { RealtimePosition } from '../../services/realtimeService';
import type { BracketPreset } from '../../types/bracket';
import type { DistanceUnit, SizingKind } from '../../utils/bracketUnits';
import { OrderSide, OrderStatus, OrderType } from '../../types/enums';
/** Order size a bracket preset asks for. Preset sizes count contracts, so they never set a decimal size. */
function presetSize(preset: BracketPreset | null | undefined, contract: Contract | null): { orderSize?: number } {
  if (!preset || isDecimalSized(contract)) return {};
  const total = preset.config.takeProfits.reduce((sum, tp) => sum + tp.size, 0);
  return total > 0 ? { orderSize: total } : {};
}

// ---------------------------------------------------------------------------
// Orders
// ---------------------------------------------------------------------------
export interface OrdersState {
  openOrders: Order[];
  setOpenOrders: (orders: Order[]) => void;
  upsertOrder: (order: Order) => void;
  removeOrder: (orderId: string) => void;
  trailOffsets: Record<string, number>;
  setTrailOffset: (orderId: string, offset: number) => void;
  clearTrailOffset: (orderId: string) => void;
}

// ---------------------------------------------------------------------------
// Positions
// ---------------------------------------------------------------------------
export interface PositionsState {
  positions: RealtimePosition[];
  setOpenPositions: (positions: RealtimePosition[], accountId: string) => void;
  upsertPosition: (pos: RealtimePosition) => void;
  clearPositions: () => void;
}

// ---------------------------------------------------------------------------
// Order Panel
// ---------------------------------------------------------------------------
export interface OrderPanelState {
  orderContract: Contract | null;
  setOrderContract: (contract: Contract) => void;
  /** Chart index whose instrument follows the order panel's (null = not linked). */
  orderLinkedToChart: number | null;
  setOrderLinkedToChart: (linked: number | null) => void;
  orderType: 'market' | 'limit';
  limitPrice: number | null;
  orderSize: number;
  /** Decimal-sized instruments can be sized by quantity or by the money to put in (utils/amountSizing). */
  sizeUnit: SizeUnit;
  orderAmount: number | null;
  setSizeUnit: (unit: SizeUnit) => void;
  setOrderAmount: (amount: number) => void;
  /** The user's own quick-size buttons, by list (utils/quickSizes); a missing list uses the defaults. */
  quickSizes: Record<string, number[]>;
  setQuickSizes: (key: string, sizes: number[] | null) => void;
  /** Unit the bracket summary shows distances in, for each kind of sizing (utils/bracketUnits). */
  bracketUnits: Partial<Record<SizingKind, DistanceUnit>>;
  setBracketUnit: (kind: SizingKind, unit: DistanceUnit) => void;
  previewEnabled: boolean;
  previewSide: OrderSide;
  previewHideEntry: boolean;
  bracketPresets: BracketPreset[];
  activePresetId: string | null;
  suspendedPresetId: string | null;
  lastPrice: number | null;
  bestBid: number | null;
  bestAsk: number | null;
  setOrderType: (t: 'market' | 'limit') => void;
  setLimitPrice: (p: number | null) => void;
  setOrderSize: (n: number) => void;
  togglePreview: () => void;
  setPreviewSide: (side: OrderSide) => void;
  setActivePresetId: (id: string | null) => void;
  suspendPreset: () => void;
  restorePreset: () => void;
  savePreset: (preset: BracketPreset) => void;
  deletePreset: (id: string) => void;
  setLastPrice: (p: number | null) => void;
  setBestBidAsk: (bid: number | null, ask: number | null) => void;
  draftSlPoints: number | null;
  draftTpPoints: (number | null)[];
  setDraftSlPoints: (p: number | null) => void;
  setDraftTpPoints: (idx: number, p: number | null) => void;
  clearDraftOverrides: () => void;
  adHocSlPoints: number | null;
  adHocTpLevels: { points: number; size: number }[];
  setAdHocSlPoints: (p: number | null) => void;
  addAdHocTp: (points: number, size: number) => void;
  removeAdHocTp: (index: number) => void;
  updateAdHocTpPoints: (index: number, points: number) => void;
  clearAdHocBrackets: () => void;
  /** Tracks bracket SL/TP prices while entry order is pending fill. Persisted to sessionStorage. */
  pendingBracketInfo: {
    entryPrice: number;
    slPrice: number | null;
    tpPrices: number[];
    side: OrderSide;
    orderSize: number;
    tpSizes: number[];
    /** True when set from a condition trigger — prices come from c.bracket, not from the active preset. */
    fromCondition?: boolean;
  } | null;
  setPendingBracketInfo: (info: OrderPanelState['pendingBracketInfo']) => void;
  /** The orderId of the entry order that pendingBracketInfo belongs to. */
  pendingEntryOrderId: string | null;
  setPendingEntryOrderId: (id: string | null) => void;
}

export type TradingSlice = OrdersState & PositionsState & OrderPanelState;

type Set = {
  (partial: Partial<TradingSlice>): void;
  (fn: (s: TradingSlice) => Partial<TradingSlice>): void;
};

export const createTradingSlice = (set: Set): TradingSlice => ({
  // Orders
  openOrders: [],
  trailOffsets: {},
  setTrailOffset: (orderId, offset) =>
    set((s) => ({ trailOffsets: { ...s.trailOffsets, [orderId]: offset } })),
  clearTrailOffset: (orderId) =>
    set((s) => {
      const next = { ...s.trailOffsets };
      delete next[orderId];
      return { trailOffsets: next };
    }),
  setOpenOrders: (openOrders) => set({ openOrders }),
  upsertOrder: (order) =>
    set((s) => {
      // For Suspended bracket legs with no prices, inject known prices from pendingBracketInfo.
      // The gateway never returns prices on Suspended orders, but we computed them at placement time.
      let enriched = order;
      if (order.status === OrderStatus.Suspended && !order.limitPrice && !order.stopPrice && s.pendingBracketInfo) {
        const qo = s.pendingBracketInfo;
        const oppSide = qo.side === OrderSide.Buy ? OrderSide.Sell : OrderSide.Buy;
        const isSl = order.customTag?.endsWith('-SL') ?? (
          order.side === oppSide && (order.type === OrderType.Stop || order.type === OrderType.TrailingStop)
        );
        const isTp = order.customTag?.endsWith('-TP') ?? (
          order.side === oppSide && order.type === OrderType.Limit
        );
        if (isSl && qo.slPrice != null) {
          enriched = { ...order, stopPrice: qo.slPrice };
        } else if (isTp && qo.tpPrices[0] != null) {
          enriched = { ...order, limitPrice: qo.tpPrices[0] };
        }
      }

      const idx = s.openOrders.findIndex((o) => o.id === enriched.id);
      if (idx === -1) return { openOrders: [...s.openOrders, enriched] };
      const prev = s.openOrders[idx];
      // Preserve existing prices when the incoming event has undefined prices (status-only updates).
      const merged = {
        ...enriched,
        limitPrice: enriched.limitPrice ?? prev.limitPrice,
        stopPrice: enriched.stopPrice ?? prev.stopPrice,
      };
      if (prev.status === merged.status && prev.size === merged.size
        && prev.limitPrice === merged.limitPrice && prev.stopPrice === merged.stopPrice
        && prev.side === merged.side && prev.type === merged.type) return s;
      const updated = [...s.openOrders];
      updated[idx] = merged;
      return { openOrders: updated };
    }),
  removeOrder: (orderId) =>
    set((s) => {
      const trailOffsets = { ...s.trailOffsets };
      delete trailOffsets[orderId];
      return { openOrders: s.openOrders.filter((o) => o.id !== orderId), trailOffsets };
    }),

  // Positions
  positions: [],
  upsertPosition: (pos) =>
    set((s) => {
      const idx = s.positions.findIndex(
        (p) => p.accountId === pos.accountId && p.contractId === pos.contractId,
      );
      if (idx === -1) return { positions: [...s.positions, pos] };
      const prev = s.positions[idx];
      if (prev.size === pos.size && prev.averagePrice === pos.averagePrice
        && prev.type === pos.type && prev.liquidationPrice === pos.liquidationPrice) return s;
      const updated = [...s.positions];
      updated[idx] = pos;
      return { positions: updated };
    }),
  setOpenPositions: (positions, accountId) =>
    set((s) => ({
      positions: [
        ...s.positions.filter((p) => p.accountId !== accountId),
        ...positions,
      ],
    })),
  clearPositions: () => set({ positions: [] }),

  // Order Panel
  orderContract: null,
  setOrderContract: (orderContract) =>
    set((s) => {
      const was = s.orderContract;
      const decimal = isDecimalSized(orderContract);
      // A size never carries over between contracts and decimal sizes, or from one such symbol to
      // another: the same number can mean a very different amount of money.
      const reset = decimal !== isDecimalSized(was) || (decimal && was?.id !== orderContract.id);
      if (!reset) return { orderContract };
      // Sized by money, the size comes from the price: the previous symbol's prices must not be used
      const stalePrices = s.sizeUnit === 'currency' && was != null
        ? { lastPrice: null, limitPrice: null, bestBid: null, bestAsk: null }
        : {};
      return withAmountSize(s, {
        ...stalePrices,
        orderContract,
        orderSize: sizingFor(orderContract).initial,
        ...presetSize(s.bracketPresets.find((p) => p.id === s.activePresetId), orderContract),
      });
    }),
  orderLinkedToChart: null as number | null,
  setOrderLinkedToChart: (orderLinkedToChart) => set({ orderLinkedToChart }),
  orderType: 'market',
  limitPrice: null,
  orderSize: 1,
  sizeUnit: 'quantity' as SizeUnit,
  orderAmount: null,
  setSizeUnit: (sizeUnit) =>
    set((s) => withAmountSize(s, {
      sizeUnit,
      // Start from what the current size is worth, so switching changes nothing
      ...(sizeUnit === 'currency' ? { orderAmount: amountForSize(s, s.orderSize) ?? s.orderAmount } : {}),
    })),
  setOrderAmount: (orderAmount) => set((s) => withAmountSize(s, { orderAmount })),
  quickSizes: {},
  setQuickSizes: (key, sizes) =>
    set((s) => {
      const quickSizes = { ...s.quickSizes };
      if (sizes) quickSizes[key] = sizes;
      else delete quickSizes[key];
      return { quickSizes };
    }),
  bracketUnits: {},
  setBracketUnit: (kind, unit) => set((s) => ({ bracketUnits: { ...s.bracketUnits, [kind]: unit } })),
  previewEnabled: false,
  previewSide: OrderSide.Buy,
  previewHideEntry: false,
  bracketPresets: [],
  activePresetId: null,
  suspendedPresetId: null,
  lastPrice: null,
  bestBid: null,
  bestAsk: null,
  setOrderType: (orderType) => set((s) => withAmountSize(s, { orderType })),
  setLimitPrice: (limitPrice) => set((s) => withAmountSize(s, { limitPrice })),
  setOrderSize: (size) => set((s) => {
    const orderSize = snapSize(size, sizingFor(s.orderContract));
    // A size picked directly (chart + / −) becomes the new amount
    const orderAmount = isAmountSized(s) ? amountForSize(s, orderSize) : null;
    return orderAmount != null ? { orderSize, orderAmount } : { orderSize };
  }),
  togglePreview: () =>
    set((s) => ({
      previewEnabled: !s.previewEnabled,
      previewHideEntry: false,
      ...(!s.previewEnabled ? {} : { draftSlPoints: null, draftTpPoints: [], adHocSlPoints: null, adHocTpLevels: [] }),
    })),
  setPreviewSide: (previewSide) => set({ previewSide }),
  setActivePresetId: (activePresetId) =>
    set((s) => {
      const preset = activePresetId ? s.bracketPresets.find((p) => p.id === activePresetId) : null;
      return {
        activePresetId,
        suspendedPresetId: null,
        draftSlPoints: null,
        draftTpPoints: [],
        adHocSlPoints: null,
        adHocTpLevels: [],
        ...presetSize(preset, s.orderContract),
      };
    }),
  suspendPreset: () =>
    set((s) => {
      if (s.activePresetId === null) return s;
      return {
        suspendedPresetId: s.activePresetId,
        activePresetId: null,
        previewEnabled: false,
        previewHideEntry: false,
        draftSlPoints: null,
        draftTpPoints: [],
      };
    }),
  restorePreset: () =>
    set((s) => {
      if (s.suspendedPresetId === null) return s;
      const preset = s.bracketPresets.find((p) => p.id === s.suspendedPresetId);
      return {
        activePresetId: s.suspendedPresetId,
        suspendedPresetId: null,
        ...presetSize(preset, s.orderContract),
      };
    }),
  savePreset: (preset) =>
    set((s) => {
      const idx = s.bracketPresets.findIndex((p) => p.id === preset.id);
      const bracketPresets = idx === -1
        ? [...s.bracketPresets, preset]
        : s.bracketPresets.map((p, i) => (i === idx ? preset : p));
      const syncSize = s.activePresetId === preset.id ? presetSize(preset, s.orderContract) : {};
      return { bracketPresets, ...syncSize };
    }),
  deletePreset: (id) =>
    set((s) => ({
      bracketPresets: s.bracketPresets.filter((p) => p.id !== id),
      activePresetId: s.activePresetId === id ? null : s.activePresetId,
    })),
  setLastPrice: (lastPrice) => set((s) => withAmountSize(s, { lastPrice })),
  setBestBidAsk: (bestBid, bestAsk) => set({ bestBid, bestAsk }),
  draftSlPoints: null,
  draftTpPoints: [],
  setDraftSlPoints: (draftSlPoints) => set({ draftSlPoints }),
  setDraftTpPoints: (idx, points) =>
    set((s) => {
      const updated = [...s.draftTpPoints];
      while (updated.length <= idx) updated.push(null);
      updated[idx] = points;
      return { draftTpPoints: updated };
    }),
  clearDraftOverrides: () => set({ draftSlPoints: null, draftTpPoints: [] }),

  // Ad-hoc brackets
  adHocSlPoints: null,
  adHocTpLevels: [],
  setAdHocSlPoints: (adHocSlPoints) => set({ adHocSlPoints }),
  addAdHocTp: (points, size) =>
    set((s) => ({ adHocTpLevels: [...s.adHocTpLevels, { points, size }] })),
  removeAdHocTp: (index) =>
    set((s) => ({ adHocTpLevels: s.adHocTpLevels.filter((_, i) => i !== index) })),
  updateAdHocTpPoints: (index, points) =>
    set((s) => ({
      adHocTpLevels: s.adHocTpLevels.map((tp, i) =>
        i === index ? { ...tp, points: Math.max(minPoints(s.orderContract), points) } : tp,
      ),
    })),
  clearAdHocBrackets: () => set({ adHocSlPoints: null, adHocTpLevels: [] }),
  pendingBracketInfo: (() => {
    try { const raw = sessionStorage.getItem('pendingBracketInfo'); return raw ? JSON.parse(raw) : null; }
    catch { return null; }
  })(),
  setPendingBracketInfo: (pendingBracketInfo) => {
    if (pendingBracketInfo) sessionStorage.setItem('pendingBracketInfo', JSON.stringify(pendingBracketInfo));
    else sessionStorage.removeItem('pendingBracketInfo');
    set({ pendingBracketInfo });
  },
  pendingEntryOrderId: sessionStorage.getItem('pendingEntryOrderId'),
  setPendingEntryOrderId: (id) => {
    if (id) sessionStorage.setItem('pendingEntryOrderId', id);
    else sessionStorage.removeItem('pendingEntryOrderId');
    set({ pendingEntryOrderId: id });
  },
});
