import type { Contract } from '../../../services/marketDataService';
import { COLOR_TEXT_MUTED } from '../../../constants/colors';
import { useStore } from '../../../store/useStore';
import { positionService } from '../../../services/positionService';
import { PositionType } from '../../../types/enums';
import { calcPnl, roundToTick } from '../../../utils/instrument';
import { markAsManualClose } from '../../../services/manualCloseTracker';
import { showToast, errorMessage } from '../../../utils/toast';
import type { ChartRefs } from './types';
import { LABEL_TEXT, BUY_COLOR, SELL_COLOR, CLOSE_BG, contrastText } from './labelUtils';
import { sizeCell } from './sizeCell';
import { currencySymbol } from '../../../utils/money';

interface Position {
  accountId: string;
  contractId: string;
  averagePrice: number;
  size: number;
  type: number;
}

/**
 * Configure cells + P&L updater on the position PriceLevelPrimitive.
 * Drag-to-create-SL/TP is handled by the primitive's onDragStart (set in useOrderLines).
 * Returns P&L updater closures.
 */
export function buildPositionLabel(
  refs: ChartRefs,
  contract: Contract,
  positions: Position[],
  activeAccountId: string | null,
): (() => void)[] {
  const pnlUpdaters: (() => void)[] = [];

  const pos = positions.find(
    (p) => p.accountId === activeAccountId && String(p.contractId) === String(contract.id) && p.size > 0,
  );
  if (!pos) return pnlUpdaters;

  const isLong = pos.type === PositionType.Long;
  const sideBg = isLong ? BUY_COLOR : SELL_COLOR;

  const posEntry = refs.orderEntries.current.find((e) => e.meta.kind === 'position');
  const posPrimitive = posEntry?.line ?? null;
  if (!posPrimitive) return pnlUpdaters;

  function fmtBoth(diff: number, pnl: number): { text: string; minWidthText: string } {
    const pts = roundToTick(diff, contract.tickSize);
    const ptsText = `${pts >= 0 ? '+' : ''}${pts.toFixed(2)} pts`;
    const dolText = `${pnl >= 0 ? '+' : ''}${currencySymbol()}${pnl.toFixed(2)}`;
    const text = useStore.getState().pnlMode === 'points' ? ptsText : dolText;
    // minWidthText is always the wider of both formats so toggling never shrinks the cell
    const minWidthText = ptsText.length >= dolText.length ? ptsText : dolText;
    return { text, minWidthText };
  }

  // Compute initial P&L
  const lp = useStore.getState().lastPrice;
  let initText: string;
  let initMinWidthText: string;
  let initBg: string;
  if (lp != null) {
    const diff = isLong ? lp - pos.averagePrice : pos.averagePrice - lp;
    const initPnl = calcPnl(diff, contract, pos.size);
    ({ text: initText, minWidthText: initMinWidthText } = fmtBoth(diff, initPnl));
    initBg = initPnl >= 0 ? BUY_COLOR : SELL_COLOR;
    refs.lastPnlCache.current = { text: initText, bg: initBg };
  } else if (refs.lastPnlCache.current.text) {
    initText = refs.lastPnlCache.current.text;
    initMinWidthText = initText;
    initBg = refs.lastPnlCache.current.bg;
  } else {
    initText = '---';
    initMinWidthText = '---';
    initBg = COLOR_TEXT_MUTED;
  }

  // Close onClick
  function handleClose(): void {
    const acct = useStore.getState().activeAccountId;
    if (!acct || !contract) return;
    markAsManualClose(contract.id);
    positionService.closePosition(acct, contract.id).catch((err) => {
      showToast('error', 'Failed to close position', errorMessage(err));
    });
  }

  function togglePnlMode(): void {
    const next = useStore.getState().pnlMode === '$' ? 'points' : '$';
    useStore.getState().setPnlMode(next);
  }

  posPrimitive.setCell('pnl', { text: initText, bg: initBg, color: contrastText(initBg), onClick: togglePnlMode, minWidthText: initMinWidthText });
  posPrimitive.setCell('size', { ...sizeCell(contract, pos.size, () => useStore.getState().lastPrice), bg: sideBg, color: contrastText(sideBg) });
  posPrimitive.setCell('close', { text: '✕', bg: CLOSE_BG, color: LABEL_TEXT, onClick: handleClose });
  posPrimitive.setCellOrder(['pnl', 'size', 'close']);

  // P&L updater — skipped only before SL/TP drag direction is established
  pnlUpdaters.push(() => {
    if (refs.draggingKey.current === 'pos' && !refs.posDrag.current?.direction) return;
    const curPrice = useStore.getState().lastPrice;
    if (curPrice == null) {
      if (refs.lastPnlCache.current.text) {
        posPrimitive.setCell('pnl', {
          text: refs.lastPnlCache.current.text,
          bg: refs.lastPnlCache.current.bg,
          color: contrastText(refs.lastPnlCache.current.bg),
          onClick: togglePnlMode,
        });
      }
      return;
    }
    const diff = isLong ? curPrice - pos.averagePrice : pos.averagePrice - curPrice;
    const pnl = calcPnl(diff, contract, pos.size);
    const bg = pnl >= 0 ? BUY_COLOR : SELL_COLOR;
    const { text, minWidthText } = fmtBoth(diff, pnl);
    refs.lastPnlCache.current = { text, bg };
    posPrimitive.setCell('pnl', { text, bg, color: contrastText(bg), onClick: togglePnlMode, minWidthText });
  });

  return pnlUpdaters;
}
