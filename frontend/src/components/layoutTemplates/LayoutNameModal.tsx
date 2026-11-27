import { useState } from 'react';
import { Modal } from '../shared/Modal';
import { Button } from '../shared/Button';
import { INPUT_SURFACE } from '../../constants/styles';

export const LAYOUT_MODAL_CLASS = 'flex flex-col rounded-2xl bg-(--color-surface) border border-(--color-border) shadow-2xl overflow-hidden';

interface Props {
  title: string;
  initialName: string;
  confirmLabel: string;
  onSubmit: (name: string) => void;
  onClose: () => void;
}

/** Asks for a layout name (create, copy, rename). */
export function LayoutNameModal({ title, initialName, confirmLabel, onSubmit, onClose }: Props) {
  const [name, setName] = useState(initialName);
  const valid = name.trim().length > 0;

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!valid) return;
    onSubmit(name.trim());
    onClose();
  }

  return (
    <Modal onClose={onClose} title={title} className={`${LAYOUT_MODAL_CLASS} w-[360px]`} headerStyle={{ padding: '12px 20px' }}>
      <form onSubmit={submit} style={{ padding: '16px 20px 20px' }}>
        <input
          autoFocus
          onFocus={(e) => e.target.select()}
          value={name}
          maxLength={80}
          onChange={(e) => setName(e.target.value)}
          placeholder="Layout name"
          className={INPUT_SURFACE}
          style={{ padding: '8px 12px' }}
        />
        <div className="flex justify-end" style={{ gap: 8, marginTop: 16 }}>
          <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="filled" disabled={!valid}>{confirmLabel}</Button>
        </div>
      </form>
    </Modal>
  );
}
