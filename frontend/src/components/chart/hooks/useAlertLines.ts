import { useEffect, useMemo, useRef } from 'react';
import type { Contract } from '../../../services/marketDataService';
import { alertService, type PriceAlert, type AlertConditionType } from '../../../services/alertService';
import { useStore } from '../../../store/useStore';
import { PriceLevelPrimitive } from '../primitives/PriceLevelPrimitive';
import type { ChartRefs } from './types';
import { showToast, errorMessage } from '../../../utils/toast';
import { COLOR_ERROR, COLOR_TEXT_BRIGHT, COLOR_TEXT_MUTED } from '../../../constants/colors';
import { snapToTickSize } from '../barUtils';
import {
  ALERT_CONDITION_LABELS, ALERT_LINE_COLOR, ALERT_LINE_COLOR_PAUSED, ALERT_PRICE_TAG_COLOR,
  ALERT_LABEL_BG, ALERT_LABEL_DIVIDER, ALERT_BIN_HOVER_BG,
  crossFor, isCrossCondition,
} from '../../../constants/alerts';

/** Price with thousands separators and the instrument's tick decimals. */
export function formatAlertPrice(price: number, tickSize: number): string {
  const s = String(tickSize);
  const dot = s.indexOf('.');
  const decimals = !tickSize || tickSize >= 1 || dot < 0 ? 0 : s.length - dot - 1;
  return price.toLocaleString('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
}

function labelText(cond: AlertConditionType, price: number, timeframe: string, tickSize: number): string {
  const base = `${ALERT_CONDITION_LABELS[cond].trimEnd()} ${formatAlertPrice(price, tickSize)}`;
  return isCrossCondition(cond) ? base : `${base} · ${timeframe}`;
}

/** Alerts shown on the chart: armed or paused (fired 'once' alerts disappear). */
function isVisible(a: PriceAlert): boolean {
  return a.status === 'active' || a.status === 'paused';
}

/**
 * Draws each price alert for the chart's instrument as a dashed white line with a
 * clock label ("Cross Above 65,000") and a bin cell that cancels it.
 * Dragging the line moves the alert; a Cross alert flips Above/Below as it passes
 * the current price. Changes are saved to the server alert engine.
 */
export function useAlertLines(refs: ChartRefs, contract: Contract | null): void {
  const alerts = useStore((s) => s.alerts);
  const linesRef = useRef<PriceLevelPrimitive[]>([]);
  const contractId = contract ? String(contract.id) : null;

  // Rebuild only when something drawn changes (not on unrelated alert updates).
  const visible = useMemo(
    () => alerts.filter((a) => a.contractId === contractId && isVisible(a)),
    [alerts, contractId],
  );
  const signature = visible
    .map((a) => `${a.id}|${a.conditionType}|${a.triggerPrice}|${a.timeframe}|${a.status}`)
    .join(';');
  const visibleRef = useRef(visible);
  visibleRef.current = visible;

  useEffect(() => {
    const series = refs.series.current;
    const container = refs.container.current;
    if (!series || !container || !contract) return;
    const tickSize = contract.tickSize;

    for (const alert of visibleRef.current) {
      const paused = alert.status === 'paused';
      const lineColor = paused ? ALERT_LINE_COLOR_PAUSED : ALERT_LINE_COLOR;
      const textColor = paused ? COLOR_TEXT_MUTED : COLOR_TEXT_BRIGHT;
      let cond = alert.conditionType;

      const line = new PriceLevelPrimitive({
        price: alert.triggerPrice,
        lineColor,
        lineStyle: 'dashed',
        lineWidth: 1,
        labelPosition: 'right',
        labelBorder: lineColor,
        dividerColor: ALERT_LABEL_DIVIDER,
        priceLabel: { visible: true, tickSize, color: ALERT_PRICE_TAG_COLOR },
        cellOrder: ['label', 'bin'],
        cells: {
          label: {
            icon: 'clock',
            text: labelText(cond, alert.triggerPrice, alert.timeframe, tickSize),
            bg: ALERT_LABEL_BG,
            color: textColor,
            hoverBg: ALERT_LABEL_BG,
          },
          bin: {
            icon: 'trash',
            text: '',
            bg: ALERT_LABEL_BG,
            color: COLOR_TEXT_MUTED,
            hoverBg: ALERT_BIN_HOVER_BG,
            hoverColor: COLOR_ERROR,
            onClick: () => {
              alertService.remove(alert.id)
                .then(() => useStore.getState().removeAlert(alert.id))
                .catch((err) => showToast('error', 'Failed to cancel alert', errorMessage(err)));
            },
          },
        },
        onDrag: (price) => {
          const snapped = snapToTickSize(price, tickSize);
          line.setPrice(snapped);
          if (isCrossCondition(cond)) {
            cond = crossFor(snapped, refs.lastBar.current?.close ?? null);
          }
          line.setCell('label', { text: labelText(cond, snapped, alert.timeframe, tickSize) });
        },
        onDragEnd: (newPrice) => {
          const snapped = snapToTickSize(newPrice, tickSize);
          if (snapped === alert.triggerPrice && cond === alert.conditionType) return;
          alertService.update(alert.id, { triggerPrice: snapped, conditionType: cond })
            .then((updated) => useStore.getState().upsertAlert(updated))
            .catch((err) => {
              cond = alert.conditionType;
              line.setPrice(alert.triggerPrice);
              line.setCell('label', { text: labelText(cond, alert.triggerPrice, alert.timeframe, tickSize) });
              showToast('error', 'Failed to move alert', errorMessage(err));
            });
        },
      });
      series.attachPrimitive(line);
      line.setChartElement(container);
      linesRef.current.push(line);
    }

    return () => {
      for (const line of linesRef.current) series.detachPrimitive(line);
      linesRef.current = [];
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature, contract, refs]);
}
