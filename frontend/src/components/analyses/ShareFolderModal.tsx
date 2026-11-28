import { useState } from 'react';
import { useStore } from '../../store/useStore';
import { Modal } from '../shared/Modal';
import { Button } from '../shared/Button';
import { CustomSelect } from '../shared/CustomSelect';
import { DIALOG_PANEL_CLASS } from '../shared/NameModal';
import { TrashIcon } from '../icons/TrashIcon';
import { INPUT_SURFACE } from '../../constants/styles';
import { analysisService } from '../../services/analysisService';
import { applyFolder, shareFolderWith, stopSharingFolder } from '../../analyses/sharedSync';
import { personColor, type AnalysisRole, type SharedFolder } from '../../analyses/analysisScope';
import { errorMessage } from '../../utils/toast';

type InviteRole = Exclude<AnalysisRole, 'owner'>;

const ROLE_OPTIONS = [
  { value: 'editor', label: 'Editor' },
  { value: 'viewer', label: 'Viewer' },
];

/**
 * Share window for one of my folders (docs/shared/analyses/ → C. Shared folders).
 * Its people get every analysis in it, including ones added later; roles apply to all of them.
 */
export function ShareFolderModal({ folderId, onClose, sample }: {
  folderId: string;
  onClose: () => void;
  /** Dev dialog gallery: show this instead of a stored folder. */
  sample?: { name: string; shared: SharedFolder };
}) {
  const local = useStore((s) => s.analysisFolders.find((f) => f.id === folderId));
  const stored = useStore((s) => s.sharedFolders.find((f) => f.id === folderId));
  const shared = sample?.shared ?? stored;
  const name = sample?.name ?? local?.name ?? '';
  const myEmail = useStore((s) => s.user?.email ?? '');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<InviteRole>('viewer');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run(action: () => Promise<SharedFolder | void>) {
    if (sample) return;
    setBusy(true);
    setError(null);
    try {
      const f = await action();
      if (f) applyFolder(f);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  function invite(e: React.FormEvent) {
    e.preventDefault();
    const value = email.trim();
    if (!value) return;
    void run(() => shareFolderWith(folderId, value, role)).then(() => setEmail(''));
  }

  const hasPeople = !!shared && shared.members.length + shared.invites.length > 0;

  return (
    <Modal onClose={onClose} title={`Share folder "${name}"`} className={`${DIALOG_PANEL_CLASS} w-[440px]`} headerStyle={{ padding: '12px 20px' }}>
      <div style={{ padding: '16px 20px 20px' }} className="flex flex-col gap-4">
        <div className="text-xs text-(--color-text-muted)" style={{ lineHeight: 1.5 }}>
          People here get every analysis in this folder, including new ones you add later. Moving an analysis out takes it away from them.
        </div>

        <form onSubmit={invite} className="flex items-center" style={{ gap: 8 }}>
          <input
            autoFocus
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="Add people by email"
            className={`${INPUT_SURFACE} flex-1 min-w-0`}
            style={{ padding: '7px 10px' }}
          />
          <CustomSelect value={role} options={ROLE_OPTIONS} onChange={(v) => setRole(v as InviteRole)} style={{ width: 96 }} />
          <Button type="submit" variant="filled" disabled={busy || !email.trim()}>Invite</Button>
        </form>
        {error && <div className="text-xs text-(--color-error)">{error}</div>}

        <div className="flex flex-col" style={{ gap: 2 }}>
          <div className="flex items-center" style={{ gap: 10, minHeight: 32 }}>
            <span className="shrink-0 rounded-full bg-(--color-text-muted)" style={{ width: 10, height: 10 }} />
            <span className="flex-1 min-w-0 truncate text-[13px] text-(--color-text)">{myEmail ? `${myEmail} (you)` : 'You'}</span>
            <span className="text-xs text-(--color-text-muted)" style={{ paddingRight: 4 }}>Owner</span>
          </div>
          {shared?.members.map((m) => (
            <div key={m.userId} className="flex items-center" style={{ gap: 10, minHeight: 32 }}>
              <span className="shrink-0 rounded-full" style={{ width: 10, height: 10, background: personColor(m.userId) }} />
              <span className="flex-1 min-w-0 truncate text-[13px] text-(--color-text)">{m.email}</span>
              <CustomSelect
                value={m.role}
                options={ROLE_OPTIONS}
                onChange={(v) => void run(() => analysisService.setFolderRole(folderId, m.userId, v as InviteRole))}
                disabled={busy}
                style={{ width: 96 }}
              />
              <Button variant="ghost" tone="danger" title="Remove" disabled={busy} onClick={() => void run(() => analysisService.removeFolderMember(folderId, m.userId))} style={{ padding: 6, border: 'none' }}>
                <TrashIcon size={13} />
              </Button>
            </div>
          ))}
          {shared?.invites.map((inv) => (
            <div key={inv.email} className="flex items-center" style={{ gap: 10, minHeight: 32 }}>
              <span className="shrink-0 rounded-full border border-(--color-border)" style={{ width: 10, height: 10 }} />
              <span className="flex-1 min-w-0 truncate text-[13px] text-(--color-text)">{inv.email}</span>
              <span className="text-xs text-(--color-text-muted)">Invited · {inv.role === 'editor' ? 'Editor' : 'Viewer'}</span>
              <Button variant="ghost" tone="danger" title="Cancel invite" disabled={busy} onClick={() => void run(() => analysisService.cancelFolderInvite(folderId, inv.email))} style={{ padding: 6, border: 'none' }}>
                <TrashIcon size={13} />
              </Button>
            </div>
          ))}
        </div>

        <div className="flex items-center" style={{ gap: 8 }}>
          {hasPeople && (
            <Button variant="ghost" tone="danger" disabled={busy} onClick={() => void run(() => stopSharingFolder(folderId))}>Stop sharing</Button>
          )}
          <span className="flex-1" />
          <Button variant="filled" onClick={onClose}>Done</Button>
        </div>
      </div>
    </Modal>
  );
}
