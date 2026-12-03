import type { Contract } from '../../../services/marketDataService';
import type { Order } from '../../../services/orderService';
import { OrderType, OrderSide, OrderStatus, PositionType } from '../../../types/enums';
import { calcPnl } from '../../../utils/instrument';
import {
  COLOR_LABEL_BG, COLOR_LABEL_TEXT, COLOR_LABEL_CLOSE, COLOR_LABEL_CLOSE_HOVER,
  COLOR_LINE_BUY, COLOR_LINE_SELL,
  COLOR_LINE_BUY_HOVER, COLOR_LINE_SELL_HOVER,
} from '../../../constants/colors';
import { currencySymbol } from '../../../utils/money';

// ── Shared colors (re-exported from central tokens) ────
export const LABEL_BG = COLOR_LABEL_BG;
export const LABEL_TEXT = COLOR_LABEL_TEXT;
export const CLOSE_BG = COLOR_LABEL_CLOSE;
export const CLOSE_BG_HOVER = COLOR_LABEL_CLOSE_HOVER;
export const BUY_COLOR = COLOR_LINE_BUY;
export const SELL_COLOR = COLOR_LINE_SELL;
export const BUY_HOVER = COLOR_LINE_BUY_HOVER;
export const SELL_HOVER = COLOR_LINE_SELL_HOVER;
export const SELL_TEXT = contrastText(SELL_COLOR);
export const BUY_TEXT = contrastText(BUY_COLOR);

/** Wire hover darken effect on a ✕ close cell. */
export function wireCloseHover(cell: HTMLDivElement): void {
  cell.style.transition = 'background var(--transition-fast)';
  cell.addEventListener('mouseenter', () => { cell.style.background = CLOSE_BG_HOVER; });
  cell.addEventListener('mouseleave', () => { cell.style.background = CLOSE_BG; });
}

// ── Order line color ──────────────────────────────────

interface PositionRef {
  averagePrice: number;
  type: number; // PositionType enum
}

/**
 * Compute the color for an order line based on profit/loss relative to position.
 * Same-side entries (adding to position) use side-based color.
 * Orders with a position use green/red based on whether the price is in profit.
 * Fallback: stops are red, limits use side-based color.
 */
export function computeOrderLineColor(
  order: Order,
  price: number,
  pos: PositionRef | undefined,
): string {
  const isLong = pos ? pos.type === PositionType.Long : undefined;

  // Same-side limit orders (entries) use side-based color, not profit/loss
  const isSameSideEntry = pos && order.type === OrderType.Limit && (
    (isLong && order.side === OrderSide.Buy) ||
    (!isLong && order.side === OrderSide.Sell)
  );

  if (isSameSideEntry) {
    return order.side === OrderSide.Buy ? BUY_COLOR : SELL_COLOR;
  }
  if (pos) {
    const inProfit = isLong ? price >= pos.averagePrice : price <= pos.averagePrice;
    return inProfit ? BUY_COLOR : SELL_COLOR;
  }
  if (order.type === OrderType.Stop || order.type === OrderType.TrailingStop) {
    return SELL_COLOR;
  }
  return order.side === OrderSide.Sell ? SELL_COLOR : BUY_COLOR;
}

// ── Order line classification ─────────────────────────

export interface OrderLineClassification {
  isSuspendedBracketLeg: boolean;
  isSl: boolean;
  tpIndex: number | null;
  color: string;
  sizeBg: string;
  isEntry: boolean;
}

export interface OrderLineCtx {
  price: number;
  pos: PositionRef | undefined;
  pendingBracketInfo: { slPrice: number | null; tpPrices: number[]; side: number; orderSize: number; tpSizes: number[]; entryPrice: number } | null;
  previewHideEntry: boolean;
  previewSide: number;
}

/**
 * Single authoritative classification for a live order line.
 * Determines role, color, sizeBg, and entry/bracket-leg status.
 * customTag wins over type inference for SL/TP role detection.
 */
export function classifyOrderLine(order: Order, ctx: OrderLineCtx): OrderLineClassification {
  const { price, pos, pendingBracketInfo, previewHideEntry, previewSide } = ctx;
  const isSuspendedBracketLeg = order.status === OrderStatus.Suspended && pendingBracketInfo != null;

  const isSl = isSuspendedBracketLeg
    ? (order.customTag?.endsWith('-SL') ?? (order.type === OrderType.Stop || order.type === OrderType.TrailingStop))
    : false;

  let tpIndex: number | null = null;
  if (isSuspendedBracketLeg && !isSl && pendingBracketInfo) {
    if (order.customTag?.endsWith('-TP')) {
      tpIndex = 0;
    } else {
      const idx = pendingBracketInfo.tpPrices.findIndex(
        (p) => Math.abs(p - (order.limitPrice ?? 0)) < 0.001,
      );
      tpIndex = idx >= 0 ? idx : null;
    }
  }

  // Color uses type-based SL/TP detection for all Suspended orders, regardless of
  // whether pendingBracketInfo is set (e.g. after cancelling the current-bracket entry).
  const isSuspendedSl = order.status === OrderStatus.Suspended &&
    (order.type === OrderType.Stop || order.type === OrderType.TrailingStop);
  const color = order.status === OrderStatus.Suspended
    ? (isSuspendedSl ? SELL_COLOR : BUY_COLOR)
    : computeOrderLineColor(order, price, pos);

  const sizeBg = order.status === OrderStatus.Suspended
    ? (isSuspendedSl ? SELL_COLOR : BUY_COLOR)
    : (order.side === OrderSide.Sell ? SELL_COLOR : BUY_COLOR);

  const isEntry = order.type === OrderType.Limit
    && order.status !== OrderStatus.Suspended
    && (
      (pendingBracketInfo != null && order.side === pendingBracketInfo.side) ||
      (previewHideEntry && order.side === previewSide)
    );

  return { isSuspendedBracketLeg, isSl, tpIndex, color, sizeBg, isEntry };
}

// ── PnL formatting ────────────────────────────────────

/** Format P&L as "+$X.XX" or "-$X.XX" given a price difference, contract, and size. */
export function formatPnl(priceDiff: number, contract: Contract, size: number): string {
  const pnl = calcPnl(priceDiff, contract, size);
  return pnl >= 0 ? `+${currencySymbol()}${Math.abs(pnl).toFixed(2)}` : `-${currencySymbol()}${Math.abs(pnl).toFixed(2)}`;
}

/** SL projected P&L text (always negative). */
export function formatSlPnl(
  orderPrice: number, slPrice: number, size: number, isBuy: boolean, contract: Contract,
): string {
  const diff = isBuy ? orderPrice - slPrice : slPrice - orderPrice;
  return formatPnl(-Math.abs(diff), contract, size).replace('+', '-');
}

/** TP projected P&L text (always positive). */
export function formatTpPnl(
  orderPrice: number, tpPrice: number, size: number, isBuy: boolean, contract: Contract,
): string {
  const diff = isBuy ? tpPrice - orderPrice : orderPrice - tpPrice;
  const pnl = calcPnl(diff, contract, size);
  return `+${currencySymbol()}${Math.abs(pnl).toFixed(2)}`;
}

// ── Size buttons ───────────────────────────────────────

export interface SizeButtonKit {
  minusEl: HTMLDivElement;
  countEl: HTMLDivElement;
  plusEl: HTMLDivElement;
  reveal(): void;
  hide(): void;
  setCount(n: number): void;
}

/**
 * Install +/- size buttons into a label size cell.
 * Creates the minus/count/plus DOM structure with hover scale animation.
 * Callers wire their own click logic via onMinus/onPlus callbacks.
 */
export function installSizeButtons(sizeCell: HTMLDivElement, opts: {
  initialCount: number;
  normalBg: string;
  hoverBg: string;
  onMinus: (e: MouseEvent) => void;
  onPlus: (e: MouseEvent) => void;
  isMinDisabled?: () => boolean;
  isPlusDisabled?: () => boolean;
}): SizeButtonKit {
  sizeCell.textContent = '';
  sizeCell.style.display = 'flex';
  sizeCell.style.alignItems = 'center';
  sizeCell.style.padding = '0';
  sizeCell.style.transition = 'background var(--transition-fast)';

  const minusEl = document.createElement('div');
  minusEl.textContent = '\u2212';
  minusEl.style.cssText = 'display:none;padding:0 4px;cursor:pointer;opacity:0;transition:opacity var(--transition-fast), transform var(--transition-fast);';
  minusEl.addEventListener('mouseenter', () => { minusEl.style.transform = 'scale(1.4)'; });
  minusEl.addEventListener('mouseleave', () => { minusEl.style.transform = ''; });
  minusEl.addEventListener('mousedown', (e) => {
    e.stopPropagation();
    e.preventDefault();
    opts.onMinus(e);
  });

  const countEl = document.createElement('div');
  countEl.textContent = String(opts.initialCount);
  countEl.style.cssText = 'padding:0 4px;';

  const plusEl = document.createElement('div');
  plusEl.textContent = '+';
  plusEl.style.cssText = 'display:none;padding:0 4px;cursor:pointer;opacity:0;transition:opacity var(--transition-fast), transform var(--transition-fast);';
  plusEl.addEventListener('mouseenter', () => { plusEl.style.transform = 'scale(1.4)'; });
  plusEl.addEventListener('mouseleave', () => { plusEl.style.transform = ''; });
  plusEl.addEventListener('mousedown', (e) => {
    e.stopPropagation();
    e.preventDefault();
    opts.onPlus(e);
  });

  sizeCell.appendChild(minusEl);
  sizeCell.appendChild(countEl);
  sizeCell.appendChild(plusEl);

  function updateDisabledState() {
    const minD = opts.isMinDisabled?.() ?? false;
    const plusD = opts.isPlusDisabled?.() ?? false;
    minusEl.style.opacity = minD ? '0.35' : '1';
    minusEl.style.cursor = minD ? 'default' : 'pointer';
    plusEl.style.opacity = plusD ? '0.35' : '1';
    plusEl.style.cursor = plusD ? 'default' : 'pointer';
  }

  function reveal() {
    minusEl.style.display = '';
    plusEl.style.display = '';
    sizeCell.style.background = opts.hoverBg;
    requestAnimationFrame(updateDisabledState);
  }

  function hide() {
    sizeCell.style.background = opts.normalBg;
    minusEl.style.opacity = '0';
    plusEl.style.opacity = '0';
    minusEl.style.display = 'none';
    plusEl.style.display = 'none';
  }

  sizeCell.addEventListener('mouseenter', reveal);
  sizeCell.addEventListener('mouseleave', hide);

  return {
    minusEl,
    countEl,
    plusEl,
    reveal,
    hide,
    setCount(n: number) { countEl.textContent = String(n); },
  };
}

// ── Label section helpers ──────────────────────────────

export interface LabelSection {
  text: string;
  bg: string;
  color: string;
}

/** Build a standard close (✕) section. */
export function closeSection(): LabelSection {
  return { text: '\u2715', bg: CLOSE_BG, color: LABEL_TEXT };
}

/** Build a neutral text label section (grey bg, black text). */
export function textSection(text: string): LabelSection {
  return { text, bg: LABEL_BG, color: LABEL_TEXT };
}

/** Build a colored size section. */
export function sizeSection(size: number, bg: string): LabelSection {
  return { text: String(size), bg, color: LABEL_TEXT };
}

/** Build a PnL section for SL (red). */
export function slPnlSection(pnlText: string): LabelSection {
  return { text: pnlText, bg: SELL_COLOR, color: LABEL_TEXT };
}

/** Build a PnL section for TP (green). */
export function tpPnlSection(pnlText: string): LabelSection {
  return { text: pnlText, bg: BUY_COLOR, color: LABEL_TEXT };
}

// ── Drag initiation ────────────────────────────────────

/** Common drag-start boilerplate: set cursors, disable chart scroll/zoom. */
export function initiateDrag(
  labelEl: HTMLElement,
  container: HTMLElement | null,
  chart: { applyOptions(opts: Record<string, unknown>): void } | null,
) {
  labelEl.style.cursor = 'grabbing';
  if (container) container.style.cursor = 'grabbing';
  if (chart) chart.applyOptions({ handleScroll: false, handleScale: false });
}

/** Common drag-end boilerplate: restore cursors, re-enable chart scroll/zoom. */
export function endDrag(
  labelEl: HTMLElement | null,
  container: HTMLElement | null,
  chart: { applyOptions(opts: Record<string, unknown>): void } | null,
) {
  if (labelEl) labelEl.style.cursor = 'grab';
  if (container) container.style.cursor = '';
  if (chart) chart.applyOptions({ handleScroll: true, handleScale: true });
}

/** Update the count text inside a size cell without destroying +/- button DOM. */
export function updateSizeCellCount(cells: HTMLDivElement[], cellIdx: number, size: number) {
  const cell = cells[cellIdx];
  if (!cell) return;
  const countDiv = cell.querySelector('div:nth-child(2)') as HTMLDivElement | null;
  if (countDiv) countDiv.textContent = String(size);
  else cell.textContent = String(size);
}

/**
 * Return '#fff' or dark text color for maximum contrast against a hex background.
 * Uses WCAG relative luminance — correctly handles saturated colors like lime green.
 */
/**
 * Return '#fff' or darkColor for maximum contrast against a CSS color string.
 * Accepts hex (#rgb, #rrggbb) or rgba/rgb(...) format.
 * Uses WCAG relative luminance.
 */
export function contrastText(color: string, darkColor = '#000000'): string {
  let r: number, g: number, b: number;

  const rgba = color.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/);
  if (rgba) {
    r = parseInt(rgba[1]); g = parseInt(rgba[2]); b = parseInt(rgba[3]);
  } else {
    let h = color.replace('#', '');
    if (h.length === 3) h = h[0]+h[0]+h[1]+h[1]+h[2]+h[2];
    if (h.length < 6) return '#fff';
    r = parseInt(h.slice(0, 2), 16);
    g = parseInt(h.slice(2, 4), 16);
    b = parseInt(h.slice(4, 6), 16);
  }

  if (isNaN(r) || isNaN(g) || isNaN(b)) return '#fff';

  const toLinear = (c: number) => {
    const normalized = c / 255;
    return normalized <= 0.04045 ? normalized / 12.92 : Math.pow((normalized + 0.055) / 1.055, 2.4);
  };
  const L = 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
  return L > 0.3 ? darkColor : '#fff';
}

/** Darken a hex color by a factor (0–1, where 0.82 = 18% darker). */
export function darken(hex: string, factor = 0.82): string {
  const hexColor = hex.replace('#', '');
  const red = Math.round(parseInt(hexColor.substring(0, 2), 16) * factor);
  const green = Math.round(parseInt(hexColor.substring(2, 4), 16) * factor);
  const blue = Math.round(parseInt(hexColor.substring(4, 6), 16) * factor);
  return `#${red.toString(16).padStart(2, '0')}${green.toString(16).padStart(2, '0')}${blue.toString(16).padStart(2, '0')}`;
}
