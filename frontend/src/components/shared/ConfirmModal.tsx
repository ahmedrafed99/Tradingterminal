import { useState } from 'react';
import { Modal } from './Modal';
import { Button } from './Button';
import { Checkbox } from './Checkbox';
import { DIALOG_PANEL_CLASS } from './NameModal';

interface Props {
  title: string;
  message: React.ReactNode;
  confirmLabel: string;
  /** Red confirm button for destructive actions. */
  danger?: boolean;
  /**
   * Shows a "Don't ask again" checkbox; called on confirm when it's ticked. The caller saves the
   * preference and should offer a way back (a Settings switch).
   */
  onDontAskAgain?: () => void;
  onConfirm: () => void;
  onClose: () => void;
}

/** Yes / cancel question before an action that can't be undone. */
export function ConfirmModal({ title, message, confirmLabel, danger, onDontAskAgain, onConfirm, onClose }: Props) {
  const [dontAsk, setDontAsk] = useState(false);
  return (
    <Modal onClose={onClose} title={title} className={`${DIALOG_PANEL_CLASS} w-[380px]`} headerStyle={{ padding: '12px 20px' }}>
      <div style={{ padding: '16px 20px 20px' }}>
        <p className="text-(--color-text)" style={{ fontSize: 13, margin: 0, lineHeight: 1.5 }}>{message}</p>
        <div className="flex items-center" style={{ gap: 8, marginTop: 20 }}>
          {onDontAskAgain && <Checkbox checked={dontAsk} onChange={setDontAsk} label={<span style={{ fontSize: 12 }}>Don't ask again</span>} />}
          <div className="flex-1" />
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button
            variant="filled"
            tone={danger ? 'danger' : 'default'}
            onClick={() => { if (dontAsk) onDontAskAgain?.(); onConfirm(); onClose(); }}
          >
            {confirmLabel}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
