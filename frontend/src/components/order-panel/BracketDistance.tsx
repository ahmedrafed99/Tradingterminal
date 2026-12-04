import { useCallback, useRef, useState } from 'react';
import { useClickOutside } from '../../hooks/useClickOutside';
import { SELECTED_TEXT } from '../../constants/styles';
import { DISTANCE_UNITS, formatDistance, type DistanceContext, type DistanceUnit } from '../../utils/bracketUnits';
import { Button } from '../shared/Button';
import { Dropdown } from '../shared/Dropdown';
import { MenuItem } from '../shared/MenuItem';

interface BracketDistanceProps {
  points: number;
  size: number;
  unit: DistanceUnit;
  context: DistanceContext;
  onPickUnit: (unit: DistanceUnit) => void;
  className: string;
  /** Text after the distance, e.g. the target's contracts */
  suffix?: string;
}

/** A stop / target distance on the bracket summary; clicking it lists the units to read it in. */
export function BracketDistance({ points, size, unit, context, onPickUnit, className, suffix = '' }: BracketDistanceProps) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useClickOutside(ref, open, close);

  const read = (u: DistanceUnit) => formatDistance(points, u, size, context);
  const shown = read(unit) ? unit : 'pts';
  const unitName: Record<DistanceUnit, string> = { money: context.currencySign, pts: 'pt', pct: '%' };

  return (
    <div ref={ref} className="relative">
      <Button
        onClick={() => setOpen((v) => !v)}
        title="Change unit"
        className="cursor-pointer"
        style={{ border: 'none', padding: '1px 5px', margin: '-1px -5px', fontSize: 'inherit', fontWeight: 'inherit' }}
      >
        <span className={className}>{read(shown)}{suffix}</span>
      </Button>
      {open && (
        <Dropdown align="right" minWidth={140} className="py-1">
          {DISTANCE_UNITS.map((u) => {
            const value = read(u);
            const selected = u === shown;
            return (
              <MenuItem
                key={u}
                selected={selected}
                disabled={value === null}
                onClick={selected ? undefined : () => { onPickUnit(u); setOpen(false); }}
                hint={value ?? '—'}
              >
                <span className={selected ? SELECTED_TEXT : ''}>{unitName[u]}</span>
              </MenuItem>
            );
          })}
        </Dropdown>
      )}
    </div>
  );
}
