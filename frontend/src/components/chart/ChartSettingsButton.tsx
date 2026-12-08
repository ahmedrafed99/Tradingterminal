import { useState, useEffect, useRef, useCallback } from 'react';
import type { IChartApi } from 'lightweight-charts';
import { ChartSettingsPopover } from './ChartSettingsPopover';
import { ChartSettingsIcon } from '../icons/ChartSettingsIcon';
import { OPEN_CHART_SETTINGS_EVENT, type ChartSettingsCategory } from './chartSettingsEvents';
import { useStore } from '../../store/useStore';
import { QUICK_ROW_STYLE, QuickSettingsCheckRow, TradeMarkersCheckRow } from './QuickSettingsCheckRow';
import { CHART_ICON_SIZE, RADIUS, SHADOW, Z } from '../../constants/layout';

interface Props {
  chartRef: React.RefObject<IChartApi | null>;
  containerRef: React.RefObject<HTMLDivElement | null>;
  /** Why the + button can't be used here; its option is greyed out and shows this. */
  quickOrderNote?: string;
  /** Instrument to offer trade markers for; null when it can't have trades. */
  tradeContractId: string | null;
}

/**
 * Gear button that fills the bottom-right dead zone of the chart
 * (the empty rectangle where the time scale meets the price scale).
 * We find the actual dead-zone <td> that lightweight-charts renders
 * and position/size the button to cover it exactly.
 */
type MenuAnchor =
  | { type: 'button' }
  | { type: 'cursor'; top: number; parentHeight: number };

const MENU_ESTIMATED_H = 170;

function getMenuStyle(
  anchor: MenuAnchor,
  rect: { w: number; h: number; r: number; b: number },
): React.CSSProperties {
  if (anchor.type === 'button') {
    return {
      position: 'absolute',
      bottom: rect.b + rect.h + 1,
      right: rect.r,
      transformOrigin: 'bottom right',
    };
  }
  const flipUp = anchor.top + MENU_ESTIMATED_H > anchor.parentHeight;
  return {
    position: 'absolute',
    right: rect.r,
    ...(flipUp
      ? { bottom: anchor.parentHeight - anchor.top, transformOrigin: 'bottom right' }
      : { top: anchor.top, transformOrigin: 'top right' }),
  };
}

export function ChartSettingsButton({ chartRef, containerRef, quickOrderNote, tradeContractId }: Props) {
  const [open, setOpen] = useState(false);
  const [inverted, setInverted] = useState(false);
  const showQuickOrder = useStore((s) => s.chartSettings.showQuickOrder);
  const setChartSettings = useStore((s) => s.setChartSettings);
  const [modalOpen, setModalOpen] = useState(false);
  const [modalCategory, setModalCategory] = useState<ChartSettingsCategory | undefined>();
  const [rect, setRect] = useState<{ w: number; h: number; r: number; b: number } | null>(null);
  const [menuAnchor, setMenuAnchor] = useState<MenuAnchor>({ type: 'button' });
  const btnRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  // Find the dead-zone cell and match its size/position
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const measure = () => {
      // LWC renders the bottom-right corner as the last <td> in the last <tr>
      // of its internal table layout. Find it by querying the actual element.
      const parent = container.parentElement;
      if (!parent) return;
      const tables = container.querySelectorAll('table');
      if (!tables.length) return;
      const table = tables[tables.length - 1];
      const rows = table.querySelectorAll('tr');
      if (!rows.length) return;
      const lastRow = rows[rows.length - 1];
      const cells = lastRow.querySelectorAll('td');
      if (!cells.length) return;
      const deadZone = cells[cells.length - 1] as HTMLElement;

      const parentRect = parent.getBoundingClientRect();
      const dzRect = deadZone.getBoundingClientRect();

      setRect({
        w: dzRect.width,
        h: dzRect.height,
        r: parentRect.right - dzRect.right,
        b: parentRect.bottom - dzRect.bottom,
      });
    };

    // Measure after chart is ready + on resize.
    // We observe both the container AND the dead-zone <td> itself, because
    // the price scale can change width (e.g. when bar data loads and price
    // labels get wider) without the outer container resizing.
    const raf = requestAnimationFrame(measure);
    const ro = new ResizeObserver(measure);
    ro.observe(container);

    // Find and observe the dead-zone cell directly so we catch price-scale
    // width changes that happen after initial data load.
    let deadZoneCell: HTMLElement | null = null;
    requestAnimationFrame(() => {
      const tables = container.querySelectorAll('table');
      if (!tables.length) return;
      const table = tables[tables.length - 1];
      const rows = table.querySelectorAll('tr');
      if (!rows.length) return;
      const lastRow = rows[rows.length - 1];
      const cells = lastRow.querySelectorAll('td');
      if (!cells.length) return;
      deadZoneCell = cells[cells.length - 1] as HTMLElement;
      ro.observe(deadZoneCell);
      // The chart redraws its table after the container resizes: the corner moves
      // without changing size, so only the table says when to look again.
      ro.observe(table);
    });

    const chart = chartRef.current;
    if (chart) {
      chart.timeScale().subscribeVisibleLogicalRangeChange(measure);
    }

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      if (chart) {
        chart.timeScale().unsubscribeVisibleLogicalRangeChange(measure);
      }
    };
  }, [chartRef, containerRef]);

  // Right-click on price axis opens the menu
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const onContextMenu = (e: MouseEvent) => {
      const chart = chartRef.current;
      if (!chart) return;
      let priceScaleWidth = 56;
      try { priceScaleWidth = chart.priceScale('right').width(); } catch { /* noop */ }
      const containerRect = container.getBoundingClientRect();
      if (e.clientX >= containerRect.right - priceScaleWidth) {
        e.preventDefault();
        const parent = container.parentElement;
        if (parent) {
          const parentRect = parent.getBoundingClientRect();
          setMenuAnchor({ type: 'cursor', top: e.clientY - parentRect.top, parentHeight: parentRect.height });
        }
        setOpen(true);
      }
    };
    container.addEventListener('contextmenu', onContextMenu);
    return () => container.removeEventListener('contextmenu', onContextMenu);
  }, [chartRef, containerRef]);

  // Close on outside click
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (
        btnRef.current?.contains(e.target as Node) ||
        menuRef.current?.contains(e.target as Node)
      ) return;
      setOpen(false);
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [open]);

  const toggleInvert = useCallback(() => {
    const chart = chartRef.current;
    if (!chart) return;
    const next = !inverted;
    setInverted(next);
    chart.applyOptions({ rightPriceScale: { invertScale: next } });
  }, [chartRef, inverted]);

  // Read the initial invert state from the chart once it's available
  useEffect(() => {
    const id = requestAnimationFrame(() => {
      const chart = chartRef.current;
      if (!chart) return;
      const opts = chart.options();
      if ((opts as any).rightPriceScale?.invertScale) {
        setInverted(true);
      }
    });
    return () => cancelAnimationFrame(id);
  }, [chartRef]);

  // Double-click on any candle opens the settings modal directly
  useEffect(() => {
    const handler = (e: Event) => {
      setModalCategory((e as CustomEvent<{ category?: ChartSettingsCategory }>).detail?.category);
      setModalOpen(true);
    };
    window.addEventListener(OPEN_CHART_SETTINGS_EVENT, handler);
    return () => window.removeEventListener(OPEN_CHART_SETTINGS_EVENT, handler);
  }, []);

  if (!rect) return null;

  return (
    <>
      <button
        ref={btnRef}
        onClick={() => { setMenuAnchor({ type: 'button' }); setOpen((v) => !v); }}
        className="hover:bg-(--color-border) transition-colors cursor-pointer"
        style={{
          position: 'absolute',
          bottom: rect.b,
          right: rect.r,
          zIndex: Z.TOOLBAR,
          width: rect.w,
          height: rect.h,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          border: 'none',
          padding: 0,
        }}
        title="Chart settings"
      >
        <ChartSettingsIcon size={CHART_ICON_SIZE} className="text-(--color-text)" />
      </button>

      {open && (
        <div
          ref={menuRef}
          style={{
            ...getMenuStyle(menuAnchor, rect),
            zIndex: Z.TOOLBAR_EDIT,
            minWidth: 160,
            background: 'var(--color-surface)',
            border: '1px solid var(--color-border)',
            borderRadius: RADIUS.LG,
            padding: '4px 0',
            boxShadow: SHADOW.MD,
            animation: 'chartSettingsFadeIn var(--transition-fast) ease-out',
          }}
        >
          <QuickSettingsCheckRow label="Invert scale" checked={inverted} onClick={toggleInvert} />
          <QuickSettingsCheckRow
            label="Plus button"
            checked={showQuickOrder}
            disabled={!!quickOrderNote}
            note={quickOrderNote}
            onClick={() => setChartSettings({ showQuickOrder: !showQuickOrder })}
          />
          {tradeContractId != null && <TradeMarkersCheckRow contractId={tradeContractId} />}
          {/* Divider */}
          <div style={{ height: 1, background: 'var(--color-border)', margin: '4px 0' }} />
          {/* More settings */}
          <button
            onClick={() => { setOpen(false); setModalCategory(undefined); setModalOpen(true); }}
            className="hover:bg-(--color-hover-soft) transition-colors cursor-pointer"
            style={QUICK_ROW_STYLE}
          >
            <ChartSettingsIcon size={16} className="text-(--color-text)" />
            <span>More settings</span>
          </button>
        </div>
      )}

      {modalOpen && <ChartSettingsPopover initialCategory={modalCategory} onClose={() => setModalOpen(false)} />}

      <style>{`
        @keyframes chartSettingsFadeIn {
          from { opacity: 0; transform: translateY(6px) scale(0.97); }
          to { opacity: 1; transform: translateY(0) scale(1); }
        }
      `}</style>
    </>
  );
}
