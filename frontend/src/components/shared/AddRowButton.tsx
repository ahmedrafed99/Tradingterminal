import { PlusIcon } from '../icons/PlusIcon';

interface Props {
  /** What it adds — shown as a label on hover and read by screen readers, e.g. "Add target". */
  label: string;
  onClick: () => void;
}

/**
 * Small round + centred under the last row of a list (targets, rules…). Always visible;
 * the label appears on hover. Hide it (don't render) when the list is at its maximum.
 */
export function AddRowButton({ label, onClick }: Props) {
  return (
    <div className="flex justify-center" style={{ marginTop: 6 }}>
      <button
        type="button"
        onClick={onClick}
        aria-label={label}
        className="group relative flex items-center justify-center rounded-full border border-(--color-border) bg-(--color-surface) text-(--color-text) hover:text-(--color-text-bright) hover:bg-(--color-hover-soft) transition-colors cursor-pointer"
        style={{ width: 26, height: 26 }}
      >
        <PlusIcon size={13} />
        <span
          className="pointer-events-none absolute left-1/2 -translate-x-1/2 whitespace-nowrap rounded-md bg-(--color-hover-toolbar) text-(--color-text-bright) opacity-0 group-hover:opacity-100 transition-opacity"
          style={{ top: 32, fontSize: 11, padding: '3px 8px', zIndex: 1 }}
        >
          {label}
        </span>
      </button>
    </div>
  );
}
