import { useState, useRef, useLayoutEffect, useEffect, useCallback, type ReactNode } from 'react';
import { Button } from './Button';
import { Dropdown } from './Dropdown';
import { MenuItem } from './MenuItem';
import { ChevronDown } from '../icons/ChevronDown';
import { useClickOutside } from '../../hooks/useClickOutside';
import { visibleCount } from '../../utils/overflow';
import { optionState, SELECTED_TEXT, OPTION_SELECTED_BG, OPTION_HOVER } from '../../constants/styles';
import { RADIUS } from '../../constants/layout';

export interface Chip {
  id: string;
  label: string;
  icon?: ReactNode;
  /** Shown faded: can be picked, but has nothing to offer yet (e.g. not connected). */
  faded?: boolean;
  title?: string;
  /**
   * Versions of this choice (e.g. live and demo), the chip's own id first. With these the chip
   * gets an arrow listing them; a picked version other than its own is named on the chip.
   */
  variants?: { id: string; label: string }[];
}

interface Props {
  chips: Chip[];
  selectedId: string | undefined;
  onSelect: (id: string) => void;
  moreLabel?: string;
}

const GAP = 4;
const FADED = 'opacity-50 grayscale';
const MORE = 'more';

const holds = (c: Chip, id: string | undefined) => c.id === id || !!c.variants?.some((v) => v.id === id);

/** The chip's text, naming the picked version when it isn't the chip's own. */
function nameOf(c: Chip, id: string | undefined): string {
  const version = c.variants?.find((v) => v.id === id && v.id !== c.id);
  return version ? `${c.label} ${version.label}` : c.label;
}

function ChipButton({ className = '', padding = '3px 10px', ...props }: React.ComponentProps<typeof Button> & { padding?: string }) {
  return (
    <Button
      variant="tab"
      className={`shrink-0 whitespace-nowrap gap-[5px] ${className}`}
      style={{ padding, height: 'auto', borderRadius: RADIUS.XL }}
      {...props}
    />
  );
}

/** One line of choices; the ones that don't fit move into a "More" dropdown. */
export function OverflowChips({ chips, selectedId, onSelect, moreLabel = 'More' }: Props) {
  const rowRef = useRef<HTMLDivElement>(null);
  const measureRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [count, setCount] = useState(chips.length);
  /** Which dropdown is open: a chip's id, or the More button's. */
  const [open, setOpen] = useState<string | null>(null);

  const selectedIndex = chips.findIndex((c) => holds(c, selectedId));
  const selected = chips[selectedIndex];

  // Widths come from a hidden copy: every chip, then the More button, then it naming the selection
  useLayoutEffect(() => {
    const row = rowRef.current!;
    const measure = measureRef.current!;
    const update = () => {
      const widths = Array.from(measure.children, (el) => (el as HTMLElement).offsetWidth);
      const [more, named] = widths.splice(chips.length);
      setCount(visibleCount(widths, row.clientWidth, GAP, more, { index: selectedIndex, buttonWidth: named ?? more }));
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(row);
    observer.observe(measure);
    return () => observer.disconnect();
  }, [chips, selectedIndex]);

  const close = useCallback(() => setOpen(null), []);
  const toggle = (key: string) => setOpen((o) => (o === key ? null : key));
  useClickOutside(menuRef, open !== null, close);
  // Escape closes the menu only, not the dialog around it
  useEffect(() => {
    if (open === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      close();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [open, close]);

  const hidden = chips.slice(count);
  const hiddenSelected = selectedIndex >= count ? selected : undefined;
  const content = (c: Chip) => <>{c.icon}{nameOf(c, selectedId)}</>;
  const moreContent = (c: Chip | undefined) => <>{c ? content(c) : moreLabel}<ChevronDown /></>;

  function chip(c: Chip, live: boolean) {
    const isSelected = live && holds(c, selectedId);
    const name = {
      title: isSelected ? undefined : c.title,
      onClick: isSelected || !live ? undefined : () => onSelect(c.id),
      tabIndex: live ? undefined : -1,
    };
    const cursor = isSelected ? 'cursor-default!' : '';

    if (!c.variants) {
      return (
        <ChipButton key={c.id} {...name} className={`${optionState(isSelected)} ${cursor} ${c.faded ? FADED : ''}`}>
          {content(c)}
        </ChipButton>
      );
    }

    const text = isSelected ? `${SELECTED_TEXT}!` : '';
    return (
      <div key={c.id} ref={live && open === c.id ? menuRef : undefined} className="relative shrink-0">
        <div
          className={`flex items-center transition-colors ${isSelected ? OPTION_SELECTED_BG : OPTION_HOVER} ${c.faded ? FADED : ''}`}
          style={{ borderRadius: RADIUS.XL }}
        >
          <ChipButton {...name} padding="3px 4px 3px 10px" className={`${text} ${cursor}`}>{content(c)}</ChipButton>
          <ChipButton
            padding="6px 8px 6px 4px"
            className={text}
            tabIndex={live ? undefined : -1}
            aria-label={`${c.label} versions`}
            onClick={live ? () => toggle(c.id) : undefined}
          >
            <ChevronDown />
          </ChipButton>
        </div>
        {live && open === c.id && (
          <Dropdown minWidth={140} className="py-1">
            {c.variants.map((v) => option(v.id, v.label))}
          </Dropdown>
        )}
      </div>
    );
  }

  function option(id: string, label: string, icon?: ReactNode) {
    const isSelected = id === selectedId;
    return (
      <MenuItem
        key={id}
        icon={icon}
        selected={isSelected}
        onClick={isSelected ? undefined : () => { onSelect(id); close(); }}
      >
        <span className={isSelected ? SELECTED_TEXT : undefined}>{label}</span>
      </MenuItem>
    );
  }

  return (
    <div ref={rowRef} className="relative flex items-center" style={{ gap: GAP }}>
      <div className="absolute inset-0 overflow-hidden invisible pointer-events-none" aria-hidden>
        <div ref={measureRef} className="flex w-max">
          {chips.map((c) => chip(c, false))}
          <ChipButton tabIndex={-1}>{moreContent(undefined)}</ChipButton>
          {selected && <ChipButton tabIndex={-1}>{moreContent(selected)}</ChipButton>}
        </div>
      </div>

      {chips.slice(0, count).map((c) => chip(c, true))}

      {hidden.length > 0 && (
        <div ref={open === MORE ? menuRef : undefined} className="relative">
          <ChipButton className={`${optionState(!!hiddenSelected)} ${hiddenSelected?.faded ? FADED : ''}`} onClick={() => toggle(MORE)}>
            {moreContent(hiddenSelected)}
          </ChipButton>
          {open === MORE && (
            <Dropdown align="right" minWidth={200} className="py-1">
              {hidden.flatMap((c) => (c.variants ?? [c]).map((v) => (
                <div key={v.id} className={c.faded ? FADED : undefined} title={v.id === selectedId ? undefined : c.title}>
                  {option(v.id, v.id === c.id ? c.label : `${c.label} ${v.label}`, c.icon)}
                </div>
              )))}
            </Dropdown>
          )}
        </div>
      )}
    </div>
  );
}
