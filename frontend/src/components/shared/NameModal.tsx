import { useState } from 'react';
import { Modal } from './Modal';
import { Button } from './Button';
import { INPUT_SURFACE } from '../../constants/styles';

/** Panel look shared by small dialogs (name prompts, confirmations, pickers). */
export const DIALOG_PANEL_CLASS = 'flex flex-col rounded-2xl bg-(--color-surface) border border-(--color-border) shadow-2xl overflow-hidden';

interface Props {
  title: string;
  initialName: string;
  confirmLabel: string;
  placeholder?: string;
  onSubmit: (name: string) => void;
  onClose: () => void;
}

/** Asks for a name (create, copy, rename a layout, watchlist…). */
export function NameModal({ title, initialName, confirmLabel, placeholder = 'Name', onSubmit, onClose }: Props) {
  const [name, setName] = useState(initialName);
  const valid = name.trim().length > 0;

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!valid) return;
    onSubmit(name.trim());
    onClose();
  }

  return (
    <Modal onClose={onClose} title={title} className={`${DIALOG_PANEL_CLASS} w-[360px]`} headerStyle={{ padding: '12px 20px' }}>
      <form onSubmit={submit} style={{ padding: '16px 20px 20px' }}>
        <input
          autoFocus
          onFocus={(e) => e.target.select()}
          value={name}
          maxLength={80}
          onChange={(e) => setName(e.target.value)}
          placeholder={placeholder}
          className={INPUT_SURFACE}
          style={{ padding: '8px 12px' }}
        />
        <div className="flex justify-end" style={{ gap: 8, marginTop: 16 }}>
          <Button type="button" variant="secondary" onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="filled" disabled={!valid}>{confirmLabel}</Button>
        </div>
      </form>
    </Modal>
  );
}
