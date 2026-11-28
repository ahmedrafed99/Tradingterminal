import { forwardRef } from 'react';
import { RADIUS } from '../../constants/layout';
import { SearchIcon } from '../icons/SearchIcon';

interface Props extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'onChange' | 'type'> {
  value: string;
  onChange: (value: string) => void;
}

/** Search field used in dialogs and pickers: magnifier icon, neutral input fill, grey border on focus. */
export const SearchInput = forwardRef<HTMLInputElement, Props>(function SearchInput({ value, onChange, className, ...rest }, ref) {
  return (
    <div
      className={`flex items-center gap-2 bg-(--color-input) border border-(--color-border) transition-colors focus-within:border-(--color-text-dim) ${className ?? ''}`}
      style={{ padding: '8px 12px', borderRadius: RADIUS.XL }}
    >
      <SearchIcon className="text-(--color-text-muted) shrink-0" />
      <input
        ref={ref}
        type="text"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="bg-transparent border-none text-[13px] text-(--color-text) flex-1 min-w-0 focus:outline-none placeholder-(--color-text-muted)"
        {...rest}
      />
    </div>
  );
});
