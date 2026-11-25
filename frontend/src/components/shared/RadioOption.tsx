interface RadioOptionProps {
  selected: boolean;
  onSelect: () => void;
  label: React.ReactNode;
  disabled?: boolean;
  className?: string;
}

/**
 * Shared radio primitive — same look and label-row behaviour as Checkbox, round with a dot when selected.
 * The caller owns the group: render one RadioOption per choice and set `selected` on the active one.
 */
export function RadioOption({ selected, onSelect, label, disabled = false, className = '' }: RadioOptionProps) {
  return (
    <label
      className={`flex items-center gap-2 cursor-pointer select-none text-[13px] text-(--color-text)${disabled ? ' opacity-50 cursor-not-allowed' : ''}${className ? ` ${className}` : ''}`}
      onClick={(e) => {
        e.preventDefault();
        if (!disabled) onSelect();
      }}
    >
      <span
        style={{
          width: 16,
          height: 16,
          borderRadius: '50%',
          border: '1px solid var(--color-border)',
          background: selected ? '#ffffff' : 'transparent',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          transition: 'background var(--transition-fast)',
          flexShrink: 0,
        }}
      >
        {selected && <span style={{ width: 6, height: 6, borderRadius: '50%', background: 'black' }} />}
      </span>
      {label}
    </label>
  );
}
