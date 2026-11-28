import { Modal } from './Modal';
import { Button } from './Button';
import { DIALOG_PANEL_CLASS } from './NameModal';

interface Props {
  title: string;
  message: React.ReactNode;
  confirmLabel: string;
  /** Red confirm button for destructive actions. */
  danger?: boolean;
  onConfirm: () => void;
  onClose: () => void;
}

/** Yes / cancel question before an action that can't be undone. */
export function ConfirmModal({ title, message, confirmLabel, danger, onConfirm, onClose }: Props) {
  return (
    <Modal onClose={onClose} title={title} className={`${DIALOG_PANEL_CLASS} w-[380px]`} headerStyle={{ padding: '12px 20px' }}>
      <div style={{ padding: '16px 20px 20px' }}>
        <p className="text-(--color-text)" style={{ fontSize: 13, margin: 0, lineHeight: 1.5 }}>{message}</p>
        <div className="flex justify-end" style={{ gap: 8, marginTop: 20 }}>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button variant="filled" tone={danger ? 'danger' : 'default'} onClick={() => { onConfirm(); onClose(); }}>
            {confirmLabel}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
