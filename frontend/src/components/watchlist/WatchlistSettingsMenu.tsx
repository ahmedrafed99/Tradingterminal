import { useRef, useState } from 'react';
import { useStore } from '../../store/useStore';
import type { WatchlistGroupBy, WatchlistSettings } from '../../store/slices/layoutSlice';
import { useClickOutside } from '../../hooks/useClickOutside';
import { Button } from '../shared/Button';
import { Checkbox } from '../shared/Checkbox';
import { Dropdown } from '../shared/Dropdown';
import { RadioOption } from '../shared/RadioOption';
import { MoreIcon } from '../icons/MoreIcon';

const GROUP_OPTIONS: Array<{ id: WatchlistGroupBy; label: string }> = [
  { id: 'none', label: 'No group' },
  { id: 'exchange', label: 'Exchange' },
  { id: 'market', label: 'Market (Spot / Perpetual)' },
];

const COLUMN_OPTIONS: Array<{ id: keyof WatchlistSettings['columns']; label: string }> = [
  { id: 'last', label: 'Last' },
  { id: 'change', label: 'Change' },
  { id: 'changePct', label: 'Change %' },
];

function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <div className="text-(--color-text-muted)" style={{ fontSize: 11, letterSpacing: 0.6, textTransform: 'uppercase', padding: '10px 16px 6px' }}>
      {children}
    </div>
  );
}

const Divider = () => <div className="border-t border-(--color-border)" style={{ margin: '4px 0' }} />;

/** The "…" menu in the watchlist header: grouping, visible columns, and how symbols are shown. */
export function WatchlistSettingsMenu() {
  const settings = useStore((s) => s.watchlistSettings);
  const update = useStore((s) => s.setWatchlistSettings);

  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useClickOutside(ref, open, () => setOpen(false));

  const row = { padding: '6px 16px' };

  return (
    <div ref={ref} className="relative">
      <Button variant="ghost" onClick={() => setOpen((o) => !o)} title="Watchlist settings" style={{ padding: 6, border: 'none' }}>
        <MoreIcon />
      </Button>
      {open && (
        <Dropdown align="right" minWidth={230} style={{ paddingBottom: 6 }}>
          <SectionLabel>Group by</SectionLabel>
          {GROUP_OPTIONS.map((o) => (
            <div key={o.id} style={row}>
              <RadioOption label={o.label} selected={settings.groupBy === o.id} onSelect={() => update({ groupBy: o.id })} />
            </div>
          ))}

          <Divider />
          <SectionLabel>Customize columns</SectionLabel>
          {COLUMN_OPTIONS.map((c) => (
            <div key={c.id} style={row}>
              <Checkbox
                label={c.label}
                checked={settings.columns[c.id]}
                onChange={(checked) => update({ columns: { ...settings.columns, [c.id]: checked } })}
              />
            </div>
          ))}

          <Divider />
          <SectionLabel>Symbol display</SectionLabel>
          <div style={row}>
            <Checkbox label="Logo" checked={settings.showLogo} onChange={(showLogo) => update({ showLogo })} />
          </div>
          <div style={row}>
            <RadioOption label="Symbol" selected={settings.symbolDisplay === 'symbol'} onSelect={() => update({ symbolDisplay: 'symbol' })} />
          </div>
          <div style={row}>
            <RadioOption label="Name" selected={settings.symbolDisplay === 'name'} onSelect={() => update({ symbolDisplay: 'name' })} />
          </div>
        </Dropdown>
      )}
    </div>
  );
}
