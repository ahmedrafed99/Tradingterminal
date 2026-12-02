import { PlusIcon } from '../icons/PlusIcon';

interface Props {
  /** What it adds — shown as the hover tooltip and read by screen readers, e.g. "Add target". */
  label: string;
  onClick: () => void;
}

/**
 * Small round + centred under the last row of a list (targets, rules…). Always visible;
 * the label shows as the app tooltip. Hide it (don't render) when the list is at its maximum.
 */
export function AddRowButton({ label, onClick }: Props) {
  return (
    <div className="flex justify-center" style={{ marginTop: 6 }}>
      <button
        type="button"
        onClick={onClick}
        aria-label={label}
        title={label}
        className="flex items-center justify-center rounded-full border border-(--color-border) bg-(--color-surface) text-(--color-text) hover:text-(--color-text-bright) hover:bg-(--color-hover-soft) transition-colors cursor-pointer"
        style={{ width: 26, height: 26 }}
      >
        <PlusIcon size={13} />
      </button>
    </div>
  );
}
