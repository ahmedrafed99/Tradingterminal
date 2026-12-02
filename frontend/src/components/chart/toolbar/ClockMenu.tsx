import { useEffect, useMemo, useRef, useState } from 'react';
import { useStore } from '../../../store/useStore';
import { useClickOutside } from '../../../hooks/useClickOutside';
import { Dropdown } from '../../shared/Dropdown';
import { Button } from '../../shared/Button';
import {
  CLOCK_TIMEZONES, getClockTimezone, getLocalTimezoneId,
  formatClockTime, formatClockZone, formatUtcOffset, type ClockTimezone,
} from '../../../utils/timezones';
import { optionState, SELECTED_COLOR } from '../../../constants/styles';

/** Ticks once a second so the clock and the offsets stay current. */
function useNow(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(id);
  }, []);
  return now;
}

/** Toolbar clock. Click it to pick the timezone it shows. */
export function ClockMenu() {
  const timezoneId = useStore((s) => s.chartSettings.clockTimezone);
  const setChartSettings = useStore((s) => s.setChartSettings);
  const now = useNow();

  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  useClickOutside(ref, open, () => setOpen(false));

  const current = getClockTimezone(timezoneId);

  // Browser's own zone on top when it isn't already one of the listed cities
  const options = useMemo<ClockTimezone[]>(() => {
    const localId = getLocalTimezoneId();
    return CLOCK_TIMEZONES.some((z) => z.id === localId)
      ? CLOCK_TIMEZONES
      : [{ id: localId, label: 'Local' }, ...CLOCK_TIMEZONES];
  }, []);

  // Bring the selected zone into view when the list opens
  useEffect(() => {
    if (!open) return;
    listRef.current?.querySelector('[data-active="true"]')?.scrollIntoView({ block: 'center' });
  }, [open]);

  return (
    <div ref={ref} className="relative self-stretch flex items-center">
      <Button
        variant="ghost"
        onClick={() => setOpen((o) => !o)}
        className="h-full cursor-pointer hover:bg-(--color-border)!"
        style={{ border: 'none', padding: '0 10px', color: 'var(--color-text)', background: open ? 'var(--color-border)' : undefined }}
        title="Change clock timezone"
      >
        <span data-ny-clock className="text-xs text-(--color-text)" style={{ fontVariantNumeric: 'tabular-nums', fontWeight: 400 }}>
          {formatClockTime(current.id, now)} {formatClockZone(current, now)}
        </span>
      </Button>

      {open && (
        <Dropdown align="right" offset={6} className="rounded-xl animate-dropdown-in" style={{ padding: 6, width: 260 }}>
          <div ref={listRef} className="overflow-y-auto" style={{ maxHeight: 360, scrollbarWidth: 'none' }}>
            {options.map((z) => {
              const active = z.id === current.id;
              return (
                <Button
                  key={z.id}
                  variant="ghost"
                  fullWidth
                  data-active={active}
                  onClick={() => { setChartSettings({ clockTimezone: z.id }); setOpen(false); }}
                  className={`justify-between! rounded-lg! cursor-pointer ${optionState(active)}`}
                  style={{
                    border: 'none',
                    padding: '7px 10px',
                    fontWeight: 400,
                    color: active ? SELECTED_COLOR : 'var(--color-text)',
                  }}
                >
                  <span>{z.label}</span>
                  {/* Fixed-width, left-aligned column so every "UTC" lines up */}
                  <span className="text-(--color-text-muted) text-left" style={{ width: 64, flexShrink: 0, fontVariantNumeric: 'tabular-nums' }}>
                    {formatUtcOffset(z.id, now)}
                  </span>
                </Button>
              );
            })}
          </div>
        </Dropdown>
      )}
    </div>
  );
}
