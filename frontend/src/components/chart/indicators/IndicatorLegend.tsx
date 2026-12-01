import { useEffect, useRef, useState } from 'react';
import { RADIUS, SHADOW, Z } from '../../../constants/layout';
import { Button } from '../../shared/Button';
import { MenuItem } from '../../shared/MenuItem';
import { ChartSettingsIcon } from '../../icons/ChartSettingsIcon';
import { TrashIcon } from '../../icons/TrashIcon';
import { ChevronUp } from '../../icons/ChevronUp';
import { ChevronDown } from '../../icons/ChevronDown';
import { useChartLegendItems, type LegendItem } from './useChartIndicators';
import { useStudyLegendStore, type StudyLegendStore, type LegendValue } from './studies/studyLegendStore';

const PILL_BG = '#00000080';
const ICON_SIZE = 13;
const ICON_BUTTON_STYLE: React.CSSProperties = { padding: 2, border: 'none', borderRadius: RADIUS.SM };
/** Row actions (settings / bin): bigger, no background, like TradingView's legend. */
const ACTION_ICON_SIZE = 16;
const ACTION_BUTTON_STYLE: React.CSSProperties = { padding: 2, border: 'none', borderRadius: RADIUS.SM, background: 'transparent' };
/** Fixed row height: tall enough for the action icons, so hovering never changes it. */
const ROW_HEIGHT = 24;
const MENU_WIDTH = 160;
/** Gap between a study pane's top edge and its legend. */
const PANE_LEGEND_OFFSET = 4;

interface MenuState { key: string; x: number; y: number }

/**
 * On-chart list of the indicators shown on this chart, under the symbol label.
 * Hover outlines the row (see-through, like TradingView) and shows its settings /
 * remove icons. Rows share one width and a fixed height, so nothing moves and the
 * icons line up in one column. Clicking a row opens a Settings / Remove menu.
 * The chevron collapses the list to a single button showing the count.
 * Studies drawn in their own pane (RSI, MACD...) are listed inside that pane instead
 * (see StudyPaneLegends).
 */
export function IndicatorLegend({ chartIndex, legendStore }: { chartIndex: number; legendStore: StudyLegendStore }) {
  useStudyLegendStore(legendStore);
  const items = useChartLegendItems(chartIndex).filter((i) => !i.pane);
  const [collapsed, setCollapsed] = useState(false);
  const [menu, setMenu] = useState<MenuState | null>(null);
  if (items.length === 0) return null;

  const menuItem = menu ? items.find((i) => i.key === menu.key) : undefined;

  return (
    <div className="flex flex-col items-start gap-1" onMouseDown={(e) => e.stopPropagation()}>
      {/* Lines share the widest row's width, so every row's buttons line up in one column */}
      {!collapsed && (
        <div className="flex flex-col" style={{ gap: 1 }}>
          {items.map((item) => (
            <LegendRow
              key={item.key}
              item={item}
              values={item.showValues ? legendStore.values(item.key) : undefined}
              menuOpen={menu?.key === item.key}
              onToggleMenu={(rect) => setMenu((m) => (m?.key === item.key ? null : { key: item.key, x: rect.left, y: rect.bottom + 3 }))}
            />
          ))}
        </div>
      )}
      <Button
        variant="ghost"
        className="pointer-events-auto"
        style={{ ...ICON_BUTTON_STYLE, background: PILL_BG, padding: '1px 4px', gap: 4 }}
        title={collapsed ? 'Show indicators' : 'Hide indicator list'}
        onClick={() => { setCollapsed((c) => !c); setMenu(null); }}
      >
        {collapsed ? <ChevronDown size={ICON_SIZE} /> : <ChevronUp size={ICON_SIZE} />}
        {collapsed && <span className="text-xs">{items.length}</span>}
      </Button>

      {menu && menuItem && (
        <LegendMenu menu={menu} item={menuItem} onClose={() => setMenu(null)} />
      )}
    </div>
  );
}

/**
 * Legend of each study drawn in its own pane (RSI, MACD...), at the top-left of
 * that pane, like TradingView. Same row look and actions as the main legend.
 */
export function StudyPaneLegends({ chartIndex, legendStore }: { chartIndex: number; legendStore: StudyLegendStore }) {
  useStudyLegendStore(legendStore);
  const items = useChartLegendItems(chartIndex).filter((i) => i.pane);
  const [menu, setMenu] = useState<MenuState | null>(null);
  const menuItem = menu ? items.find((i) => i.key === menu.key) : undefined;

  return (
    <>
      {items.map((item) => {
        const top = legendStore.paneTop(item.key);
        if (top === undefined) return null;
        return (
          <div
            key={item.key}
            className="absolute left-2 pointer-events-none select-none"
            style={{ top: top + PANE_LEGEND_OFFSET, zIndex: Z.HEADER }}
            onMouseDown={(e) => e.stopPropagation()}
          >
            <LegendRow
              item={item}
              values={item.showValues ? legendStore.values(item.key) : undefined}
              menuOpen={menu?.key === item.key}
              onToggleMenu={(rect) => setMenu((m) => (m?.key === item.key ? null : { key: item.key, x: rect.left, y: rect.bottom + 3 }))}
            />
          </div>
        );
      })}
      {menu && menuItem && (
        <LegendMenu menu={menu} item={menuItem} onClose={() => setMenu(null)} />
      )}
    </>
  );
}

function LegendRow({ item, values, menuOpen, onToggleMenu }: {
  item: LegendItem;
  /** Values at the crosshair (or the last bar), in the study's line colours. */
  values?: LegendValue[];
  menuOpen: boolean;
  onToggleMenu: (rect: DOMRect) => void;
}) {
  const outlined = menuOpen ? 'border-(--color-text-dim)' : 'border-transparent hover:border-(--color-text-dim)';
  return (
    <div
      data-legend-row={item.key}
      className={`group pointer-events-auto flex items-center gap-2 cursor-pointer transition-colors border ${outlined}`}
      style={{ height: ROW_HEIGHT, borderRadius: RADIUS.MD, padding: '0 3px 0 2px' }}
      onClick={(e) => onToggleMenu(e.currentTarget.getBoundingClientRect())}
      onDoubleClick={item.openSettings ?? undefined}
    >
      {/* Label keeps a dark backing over the candles; it clears while the row is outlined */}
      <div
        className={`flex items-center gap-1 text-xs font-medium leading-tight text-(--color-text) whitespace-nowrap transition-colors ${menuOpen ? '' : 'bg-black/50 group-hover:bg-transparent'}`}
        style={{ borderRadius: RADIUS.SM, padding: '1px 3px' }}
      >
        <span>{item.label}</span>
        {values?.map((v, i) => (
          <span key={i} className="tabular-nums" style={{ color: v.color, marginLeft: i === 0 ? 4 : 0 }}>{v.text}</span>
        ))}
      </div>

      {/* Actions: always in the layout (hidden until hover) so the row width never changes;
          pushed to the row's end, so every row's icons sit in the same column. */}
      <span
        className={`ml-auto flex items-center gap-0.5 ${menuOpen ? 'invisible' : 'invisible group-hover:visible'}`}
        onClick={(e) => e.stopPropagation()}
        onDoubleClick={(e) => e.stopPropagation()}
      >
        {/* Settings slot is kept even when there are no settings, so the bin never shifts */}
        {item.openSettings ? (
          <Button variant="ghost" style={ACTION_BUTTON_STYLE} title="Settings" onClick={item.openSettings}>
            <ChartSettingsIcon size={ACTION_ICON_SIZE} />
          </Button>
        ) : (
          <span aria-hidden style={{ width: ACTION_ICON_SIZE + 4, height: ACTION_ICON_SIZE + 4 }} />
        )}
        <Button variant="ghost" tone="danger" style={ACTION_BUTTON_STYLE} title="Remove" onClick={item.remove}>
          <TrashIcon size={ACTION_ICON_SIZE + 1} />
        </Button>
      </span>
    </div>
  );
}

function LegendMenu({ menu, item, onClose }: { menu: MenuState; item: LegendItem; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    // Capture phase: the legend stops mousedown from bubbling to the chart
    const onDown = (e: MouseEvent) => {
      const target = e.target as Element;
      if (ref.current?.contains(target)) return;
      // A click on the same row toggles it closed through the row's own handler
      if (target.closest?.(`[data-legend-row="${CSS.escape(menu.key)}"]`)) return;
      onClose();
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('mousedown', onDown, true);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown, true);
      document.removeEventListener('keydown', onKey);
    };
  }, [menu.key, onClose]);

  return (
    <div
      ref={ref}
      className="pointer-events-auto"
      onContextMenu={(e) => e.preventDefault()}
      style={{
        position: 'fixed',
        left: Math.min(menu.x, window.innerWidth - MENU_WIDTH - 4),
        top: menu.y,
        zIndex: Z.DROPDOWN + 10,
        minWidth: MENU_WIDTH,
        background: 'var(--color-surface)',
        border: '1px solid var(--color-border)',
        borderRadius: RADIUS.LG,
        padding: '4px 0',
        boxShadow: SHADOW.MD,
      }}
    >
      {item.openSettings && (
        <MenuItem icon={<ChartSettingsIcon />} onClick={() => { onClose(); item.openSettings?.(); }}>Settings</MenuItem>
      )}
      <MenuItem icon={<TrashIcon />} danger onClick={() => { onClose(); item.remove(); }}>Remove</MenuItem>
    </div>
  );
}
