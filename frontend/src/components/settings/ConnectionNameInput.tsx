import { useRef, useState } from 'react';
import { INPUT_SURFACE } from '../../constants/styles';

/** In-place rename of a connection: Enter or clicking away saves, Escape cancels. */
export function ConnectionNameInput({ initial, placeholder, onSave, onCancel }: {
  initial: string;
  placeholder: string;
  onSave: (name: string) => void;
  onCancel: () => void;
}) {
  const [value, setValue] = useState(initial);
  const done = useRef(false);

  function finish(save: boolean) {
    if (done.current) return;
    done.current = true;
    const name = value.trim();
    if (save && name !== initial) onSave(name);
    else onCancel();
  }

  return (
    <input
      autoFocus
      onFocus={(e) => e.target.select()}
      value={value}
      maxLength={60}
      placeholder={placeholder}
      aria-label="Connection name"
      onChange={(e) => setValue(e.target.value)}
      onBlur={() => finish(true)}
      onKeyDown={(e) => {
        if (e.key !== 'Enter' && e.key !== 'Escape') return;
        e.stopPropagation(); // Escape must not close Settings
        finish(e.key === 'Enter');
      }}
      className={INPUT_SURFACE}
      style={{ padding: '4px 10px', maxWidth: 280 }}
    />
  );
}
