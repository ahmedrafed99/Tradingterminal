import { useRef, useState } from 'react';
import { useStore } from '../../../store/useStore';
import { useClickOutside } from '../../../hooks/useClickOutside';
import { Dropdown } from '../../shared/Dropdown';
import { Button } from '../../shared/Button';
import { Toggle } from '../../shared/Toggle';
import { LayoutIcon } from '../../icons/LayoutIcon';
import { LAYOUT_GROUPS, getLayout } from '../../../constants/chartLayouts';
import { SECTION_LABEL } from '../../../constants/styles';
import type { LayoutSync } from '../../../store/slices/chartPanesSlice';
import { SELECTED_COLOR } from '../../../constants/styles';

const SYNC_OPTIONS: { key: keyof LayoutSync; label: string; hint: string }[] = [
  { key: 'symbol', label: 'Symbol', hint: 'Changing the instrument on one chart changes it on every chart' },
  { key: 'interval', label: 'Interval', hint: 'Changing the timeframe on one chart changes it on every chart' },
  { key: 'crosshair', label: 'Crosshair', hint: 'The crosshair follows the mouse on every chart' },
  { key: 'time', label: 'Time', hint: 'Scrolling or zooming one chart moves every chart to the same time' },
];

/** Toolbar button + dropdown to pick a multi-chart layout and what the charts keep in sync. */
export function LayoutPicker() {
  const layoutId = useStore((s) => s.layoutId);
  const setLayout = useStore((s) => s.setLayout);
  const layoutSync = useStore((s) => s.layoutSync);
  const setLayoutSync = useStore((s) => s.setLayoutSync);

  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useClickOutside(ref, open, () => setOpen(false));

  const current = getLayout(layoutId);

  return (
    <div ref={ref} className="relative self-stretch flex items-center">
      <Button
        variant="ghost"
        onClick={() => setOpen((o) => !o)}
        className="h-full"
        style={{ border: 'none', padding: '0 12px', color: 'var(--color-text)', background: open ? 'var(--color-border)' : undefined }}
        title="Chart layout"
      >
        <LayoutIcon layout={current} size={18} />
      </Button>

      {open && (
        <Dropdown align="right" offset={6} className="rounded-xl animate-dropdown-in" style={{ padding: 8, width: 'max-content' }}>
          {/* Layouts, one row per chart count */}
          <div>
            {LAYOUT_GROUPS.map((group) => (
              <div
                key={group.count}
                className="flex items-center border-b border-(--color-border)/50 last:border-b-0"
                style={{ padding: '3px 0' }}
              >
                <span
                  className="text-(--color-text-muted)"
                  style={{ width: 24, fontSize: 12, fontVariantNumeric: 'tabular-nums', paddingLeft: 4 }}
                >
                  {group.count}
                </span>
                <div className="flex items-center" style={{ gap: 2 }}>
                  {group.layouts.map((layout) => {
                    const active = layout.id === current.id;
                    return (
                      <Button
                        key={layout.id}
                        variant="ghost"
                        onClick={() => { setLayout(layout.id); setOpen(false); }}
                        title={`${layout.count} chart${layout.count > 1 ? 's' : ''}`}
                        style={{
                          border: 'none',
                          padding: 6,
                          borderRadius: 6,
                          color: active ? SELECTED_COLOR : undefined,
                          background: active ? 'var(--color-border)' : undefined,
                        }}
                      >
                        <LayoutIcon layout={layout} size={20} />
                      </Button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>

          {/* What the charts keep in sync */}
          <div style={{ padding: '12px 4px 2px' }}>
            <div className={SECTION_LABEL} style={{ fontSize: 11, marginBottom: 8 }}>Sync in layout</div>
            <div className="flex flex-col" style={{ gap: 10 }}>
              {SYNC_OPTIONS.map((opt) => (
                <Toggle
                  key={opt.key}
                  value={layoutSync[opt.key]}
                  onChange={(v) => setLayoutSync({ [opt.key]: v })}
                  label={<span title={opt.hint} style={{ fontSize: 13 }}>{opt.label}</span>}
                />
              ))}
            </div>
          </div>
        </Dropdown>
      )}
    </div>
  );
}
