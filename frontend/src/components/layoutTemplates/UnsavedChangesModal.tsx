import { Modal } from '../shared/Modal';
import { Button } from '../shared/Button';
import { DIALOG_PANEL_CLASS as LAYOUT_MODAL_CLASS } from '../shared/NameModal';

interface Props {
  name: string;
  onSave: () => void;
  onDiscard: () => void;
  onCancel: () => void;
}

/** Shown before leaving a layout with unsaved changes (autosave off). */
export function UnsavedChangesModal({ name, onSave, onDiscard, onCancel }: Props) {
  return (
    <Modal onClose={onCancel} title="Unsaved changes" className={`${LAYOUT_MODAL_CLASS} w-[380px]`} headerStyle={{ padding: '12px 20px' }}>
      <div style={{ padding: '16px 20px 20px' }}>
        <p className="text-(--color-text)" style={{ fontSize: 13, margin: 0 }}>
          Save the changes to <b>{name}</b> before switching?
        </p>
        <div className="flex justify-end" style={{ gap: 8, marginTop: 20 }}>
          <Button variant="secondary" onClick={onCancel}>Cancel</Button>
          <Button variant="secondary" onClick={onDiscard}>Don't save</Button>
          <Button variant="filled" onClick={onSave}>Save</Button>
        </div>
      </div>
    </Modal>
  );
}
