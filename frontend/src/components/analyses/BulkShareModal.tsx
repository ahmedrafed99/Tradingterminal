import { useState } from 'react';
import { Modal } from '../shared/Modal';
import { Button } from '../shared/Button';
import { CustomSelect } from '../shared/CustomSelect';
import { DIALOG_PANEL_CLASS } from '../shared/NameModal';
import { INPUT_SURFACE } from '../../constants/styles';
import { shareManyWith } from '../../analyses/sharedSync';
import { showToast, errorMessage } from '../../utils/toast';

const ROLE_OPTIONS = [
  { value: 'editor', label: 'Editor' },
  { value: 'viewer', label: 'Viewer' },
];

/**
 * Share several selected analyses with one person: one window, one invite listing them all.
 * Only analyses the user owns (or private ones) are shared; the rest are listed as skipped.
 */
export function BulkShareModal({ names, ids, skippedCount, onDone, onClose }: {
  /** Names of the analyses that will be shared. */
  names: string[];
  ids: string[];
  /** Selected analyses someone else owns (can't be shared by this user). */
  skippedCount: number;
  onDone: () => void;
  onClose: () => void;
}) {
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<'editor' | 'viewer'>('editor');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const value = email.trim();
    if (!value) return;
    setBusy(true);
    setError(null);
    try {
      const r = await shareManyWith(ids, value, role);
      const extra = [r.skipped && `${r.skipped} they already had`, r.full && `${r.full} full`].filter(Boolean).join(', ');
      showToast('success', `Shared ${r.added} ${r.added === 1 ? 'analysis' : 'analyses'} with ${value}`, extra ? `Skipped: ${extra}.` : undefined);
      onDone();
      onClose();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  const shown = names.slice(0, 6);
  return (
    <Modal onClose={onClose} title={`Share ${names.length} ${names.length === 1 ? 'analysis' : 'analyses'}`} className={`${DIALOG_PANEL_CLASS} w-[440px]`} headerStyle={{ padding: '12px 20px' }}>
      <form onSubmit={(e) => void submit(e)} style={{ padding: '16px 20px 20px' }} className="flex flex-col gap-4">
        <div className="flex items-center" style={{ gap: 8 }}>
          <input
            autoFocus
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="Add people by email"
            className={`${INPUT_SURFACE} flex-1 min-w-0`}
            style={{ padding: '7px 10px' }}
          />
          <CustomSelect value={role} options={ROLE_OPTIONS} onChange={(v) => setRole(v as 'editor' | 'viewer')} style={{ width: 96 }} />
        </div>
        <div className="text-xs text-(--color-text-muted)" style={{ lineHeight: 1.6 }}>
          They get one invite for:{' '}
          <span className="text-(--color-text)">{shown.join(', ')}{names.length > shown.length ? ` +${names.length - shown.length} more` : ''}</span>.
          {skippedCount > 0 && <> {skippedCount} selected {skippedCount === 1 ? 'analysis was' : 'analyses were'} shared with you by someone else and {skippedCount === 1 ? 'is' : 'are'} left out.</>}
        </div>
        {error && <div className="text-xs text-(--color-error)">{error}</div>}
        <div className="flex justify-end" style={{ gap: 8 }}>
          <Button type="button" variant="secondary" onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="filled" disabled={busy || !email.trim() || ids.length === 0}>Share</Button>
        </div>
      </form>
    </Modal>
  );
}
