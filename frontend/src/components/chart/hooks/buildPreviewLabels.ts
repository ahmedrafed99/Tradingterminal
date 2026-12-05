import type { Contract } from '../../../services/marketDataService';
import { useStore } from '../../../store/useStore';
import { orderService, type PlaceOrderParams } from '../../../services/orderService';
import { bracketEngine } from '../../../services/bracketEngine';
import { OrderType, OrderSide } from '../../../types/enums';
import { calcPnl, roundToTick } from '../../../utils/instrument';
import { showToast, errorMessage } from '../../../utils/toast';
import { resolvePreviewConfig, fitTpsToOrderSize } from './resolvePreviewConfig';
import { buildNativeBracketParams, buildNativeSLOnly } from '../../../types/bracket';
import type { ChartRefs } from './types';
import { LABEL_TEXT, LABEL_BG, BUY_COLOR, SELL_COLOR, SELL_TEXT, BUY_TEXT, CLOSE_BG } from './labelUtils';
import { COLOR_LINE_BUY, COLOR_LINE_SELL } from '../../../constants/colors';
import { getSchedule } from '../../../utils/marketHours';
import { currencySymbol } from '../../../utils/money';
import { defaultBracketPoints, minPoints } from '../../../utils/instrument';
import { isDecimalSized } from '../../../utils/sizing';
import { maxTargets } from '../../../utils/targets';
import { amountProblem } from '../../../utils/amountSizing';
import { blockNewTrade } from '../../../utils/tradingSwitch';

/**
 * Build labels for preview lines (entry, SL, TP).
 * Sets cell content and onClick handlers on PriceLevelPrimitive instances.
 * Returns P&L updater closures.
 */
export function buildPreviewLabels(
  refs: ChartRefs,
  contract: Contract,
): (() => void)[] {
  const pnlUpdaters: (() => void)[] = [];

  const snap = useStore.getState();
  const pvSide = snap.previewSide;
  const previewTotalSize = snap.orderSize;
  const hasPreset = snap.bracketPresets.some((p) => p.id === snap.activePresetId);
  const previewPreset = snap.bracketPresets.find((p) => p.id === snap.activePresetId);
  const previewTpSizes = hasPreset
    ? fitTpsToOrderSize(previewPreset?.config.takeProfits ?? [], snap.orderSize).map((tp) => tp.size)
    : fitTpsToOrderSize(snap.adHocTpLevels, snap.orderSize).map((tp) => tp.size);

  for (let i = 0; i < refs.previewRoles.current.length; i++) {
    const role = refs.previewRoles.current[i];
    const price = refs.previewPrices.current[i];
    if (price == null) continue;

    const primitive = refs.previewLines.current[i];
    if (!primitive) continue;

    // ── Entry ─────────────────────────────────────────────────────────────────
    if (role.kind === 'entry') {
      if (snap.previewHideEntry) {
        primitive.setCellOrder([]);
        continue;
      }

      const onExecute = async () => {
        if (!getSchedule(contract?.marketType).isOpen()) {
          showToast('warning', 'Market closed', 'Market is closed. Orders cannot be placed.');
          return;
        }
        const store = useStore.getState();
        if (!store.activeAccountId || !contract) return;
        const sizeIssue = amountProblem(store);
        if (sizeIssue) {
          showToast('warning', 'Check the order size', sizeIssue);
          return;
        }
        const side: OrderSide = store.previewSide;

        const params: PlaceOrderParams = {
          accountId: store.activeAccountId,
          contractId: contract.id,
          type: store.orderType === 'market' ? OrderType.Market : OrderType.Limit,
          side,
          size: store.orderSize,
        };
        if (store.orderType === 'limit' && store.limitPrice != null) {
          params.limitPrice = store.limitPrice;
        }

        if (blockNewTrade({ accountId: store.activeAccountId, contractId: contract.id, side, size: store.orderSize })) return;

        // With new trades off this is a closing order, which takes no brackets
        const mergedConfig = store.newTradesOff ? null : resolvePreviewConfig();
        const bracketsActive = mergedConfig != null
          && (mergedConfig.stopLoss.points >= minPoints(contract) || mergedConfig.takeProfits.length >= 1);

        let engineArmed = false;
        if (bracketsActive && mergedConfig) {
          const nativeBrackets = buildNativeBracketParams(mergedConfig, side, contract);
          if (nativeBrackets) {
            Object.assign(params, nativeBrackets);
          } else {
            const nativeSL = buildNativeSLOnly(mergedConfig, side, contract);
            if (nativeSL) Object.assign(params, nativeSL);

            bracketEngine.armForEntry({
              accountId: store.activeAccountId,
              contractId: contract.id,
              entrySide: side,
              entrySize: store.orderSize,
              config: mergedConfig,
              contract: contract,
              nativeSL: !!nativeSL,
            });
            engineArmed = true;
          }
        }

        try {
          const { orderId } = await orderService.placeOrder(params);
          if (engineArmed) bracketEngine.confirmEntryOrderId(orderId);
          const store = useStore.getState();
          store.clearDraftOverrides();
          if (store.orderType === 'market') {
            store.clearAdHocBrackets();
            store.togglePreview();
          } else {
            useStore.setState({ previewHideEntry: true });
          }
        } catch (err) {
          showToast('error', 'Order placement failed', errorMessage(err));
          if (engineArmed) bracketEngine.clearSession();
        }
      };

      const entrySideBg = pvSide === OrderSide.Buy ? BUY_COLOR : SELL_COLOR;
      const entrySideText = pvSide === OrderSide.Buy ? BUY_TEXT : SELL_TEXT;

      const orderTypeLabel = snap.orderType === 'market' ? 'Market' : 'Limit';
      primitive.setCell('pnl', {
        text: pvSide === OrderSide.Buy ? `${orderTypeLabel} Buy` : `${orderTypeLabel} Sell`,
        bg: LABEL_BG,
        color: LABEL_TEXT,
        onClick: onExecute,
      });
      primitive.setCell('size', {
        text: String(previewTotalSize),
        bg: entrySideBg,
        color: entrySideText,
      });

      const cellOrder: string[] = ['pnl', 'size'];

      if (!hasPreset) {
        const curAdHocSl = snap.adHocSlPoints;
        const allocatedTpSize = snap.adHocTpLevels.reduce((sum, tp) => sum + tp.size, 0);
        const remainingContracts = previewTotalSize - allocatedTpSize;

        if (curAdHocSl == null) {
          primitive.setCell('addsl', {
            text: '+SL',
            bg: `${COLOR_LINE_SELL}80`,
            color: LABEL_TEXT,
            onClick: () => {
              const st = useStore.getState();
              st.setAdHocSlPoints(defaultBracketPoints(contract, 'sl', st.limitPrice ?? st.lastPrice));
            },
          });
          cellOrder.push('addsl');
        }
        // Contracts: while some are unallocated. Decimal sizes: while the broker takes another target
        if (isDecimalSized(contract) ? snap.adHocTpLevels.length < maxTargets(contract) : remainingContracts > 0) {
          primitive.setCell('addtp', {
            text: '+TP',
            bg: `${COLOR_LINE_BUY}80`,
            color: LABEL_TEXT,
            onClick: () => {
              const store = useStore.getState();
              const tpCount = store.adHocTpLevels.length;
              const points = defaultBracketPoints(contract, 'tp', store.limitPrice ?? store.lastPrice);
              store.addAdHocTp(points * (tpCount + 1), isDecimalSized(contract) ? store.orderSize : 1);
            },
          });
          cellOrder.push('addtp');
        }
      }

      primitive.setCell('close', {
        text: '✕',
        bg: CLOSE_BG,
        color: LABEL_TEXT,
        onClick: () => useStore.getState().togglePreview(),
      });
      cellOrder.push('close');
      primitive.setCellOrder(cellOrder);
      continue;
    }

    // ── SL ────────────────────────────────────────────────────────────────────
    if (role.kind === 'sl') {
      const displaySize = previewTotalSize;
      const entryPrice = refs.previewPrices.current[0] ?? 0;
      const slDiff = pvSide === OrderSide.Buy ? entryPrice - price : price - entryPrice;
      const slPnl = calcPnl(slDiff, contract, displaySize);
      const pnlText = snap.pnlMode === 'points'
        ? `-${roundToTick(slDiff, contract.tickSize).toFixed(2)} pts`
        : `-${currencySymbol()}${Math.abs(slPnl).toFixed(2)}`;

      const onCancel = hasPreset
        ? () => useStore.getState().setDraftSlPoints(0)
        : () => useStore.getState().setAdHocSlPoints(null);

      primitive.setCell('pnl', { text: pnlText, bg: SELL_COLOR, color: SELL_TEXT });
      primitive.setCell('size', { text: String(displaySize), bg: SELL_COLOR, color: SELL_TEXT });
      primitive.setCell('close', { text: '✕', bg: CLOSE_BG, color: LABEL_TEXT, onClick: onCancel });
      primitive.setCellOrder(['pnl', 'size', 'close']);

      const previewIdx = i;
      pnlUpdaters.push(() => {
        const ep = refs.previewPrices.current[0] ?? 0;
        const sp = refs.previewPrices.current[previewIdx] ?? price;
        const s1 = useStore.getState();
        const sz = s1.orderSize;
        const diff = s1.previewSide === OrderSide.Buy ? ep - sp : sp - ep;
        const pnl = calcPnl(diff, contract, sz);
        primitive.setCell('pnl', {
          text: s1.pnlMode === 'points'
            ? `-${roundToTick(diff, contract.tickSize).toFixed(2)} pts`
            : `-${currencySymbol()}${Math.abs(pnl).toFixed(2)}`,
          bg: SELL_COLOR,
          color: SELL_TEXT,
        });
      });
      continue;
    }

    // ── TP ────────────────────────────────────────────────────────────────────
    if (role.kind === 'tp') {
      const displaySize = previewTpSizes[role.index] ?? previewTotalSize;
      const entryPrice = refs.previewPrices.current[0] ?? 0;
      const tpDiff = pvSide === OrderSide.Buy ? price - entryPrice : entryPrice - price;
      const tpPnl = calcPnl(tpDiff, contract, displaySize);
      const pnlText = snap.pnlMode === 'points'
        ? `+${roundToTick(tpDiff, contract.tickSize).toFixed(2)} pts`
        : `+${currencySymbol()}${Math.abs(tpPnl).toFixed(2)}`;

      const onCancel = hasPreset
        ? () => useStore.getState().setDraftTpPoints(role.index, 0)
        : () => useStore.getState().removeAdHocTp(role.index);

      primitive.setCell('pnl', { text: pnlText, bg: BUY_COLOR, color: BUY_TEXT });
      primitive.setCell('size', { text: String(displaySize), bg: BUY_COLOR, color: BUY_TEXT });
      primitive.setCell('close', { text: '✕', bg: CLOSE_BG, color: LABEL_TEXT, onClick: onCancel });
      primitive.setCellOrder(['pnl', 'size', 'close']);

      const tpIdx = role.index;
      const previewIdx = i;
      pnlUpdaters.push(() => {
        const ep = refs.previewPrices.current[0] ?? 0;
        const tp = refs.previewPrices.current[previewIdx] ?? price;
        const s2 = useStore.getState();
        const presetCfg = s2.bracketPresets.find((p) => p.id === s2.activePresetId);
        const fittedTps = presetCfg
          ? fitTpsToOrderSize(presetCfg.config.takeProfits, s2.orderSize)
          : fitTpsToOrderSize(s2.adHocTpLevels, s2.orderSize);
        const sz = fittedTps[tpIdx]?.size ?? s2.orderSize;
        const diff = s2.previewSide === OrderSide.Buy ? tp - ep : ep - tp;
        const pnl = calcPnl(diff, contract, sz);
        primitive.setCell('pnl', {
          text: s2.pnlMode === 'points'
            ? `+${roundToTick(diff, contract.tickSize).toFixed(2)} pts`
            : `+${currencySymbol()}${Math.abs(pnl).toFixed(2)}`,
          bg: BUY_COLOR,
          color: BUY_TEXT,
        });
      });
    }
  }

  return pnlUpdaters;
}
