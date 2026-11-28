import { useState } from 'react';
import { useStore } from '../../store/useStore';
import { Modal } from '../shared/Modal';
import { Button } from '../shared/Button';
import { CustomSelect } from '../shared/CustomSelect';
import { RadioOption } from '../shared/RadioOption';
import { DIALOG_PANEL_CLASS } from '../shared/NameModal';
import { TrashIcon } from '../icons/TrashIcon';
import { INPUT_SURFACE, SECTION_LABEL } from '../../constants/styles';
import { analysisService } from '../../services/analysisService';
import { applyAnalysis } from '../../analyses/sharedSync';
import { personColor, type AnalysisRole, type EditMode, type SharedAnalysis } from '../../analyses/analysisScope';
import { errorMessage } from '../../utils/toast';

type InviteRole = Exclude<AnalysisRole, 'owner'>;

const ROLE_OPTIONS = [
  { value: 'editor', label: 'Editor' },
  { value: 'viewer', label: 'Viewer' },
];

/**
 * Share window for a shared analysis (owner): invite by email, change roles, remove people,
 * choose who may change whose drawings. See docs/shared/analyses/ → Share window.
 */
export function ShareAnalysisModal({ analysisId, onClose, sample }: {
  analysisId: string;
  onClose: () => void;
  /** Dev dialog gallery: show this instead of a stored analysis. */
  sample?: SharedAnalysis;
}) {
  const stored = useStore((s) => s.sharedAnalyses.find((a) => a.id === analysisId));
  const analysis = sample ?? stored;
  const myId = useStore((s) => s.user?.id ?? null);
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<InviteRole>('editor');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!analysis) return null;
  const isOwner = analysis.myRole === 'owner';

  async function run(action: () => Promise<SharedAnalysis>) {
    setBusy(true);
    setError(null);
    try {
      applyAnalysis(await action());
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
    void run(() => analysisService.addMember(analysisId, value, role)).then(() => setEmail(''));
  }

  return (
    <Modal onClose={onClose} title={`Share "${analysis.name}"`} className={`${DIALOG_PANEL_CLASS} w-[440px]`} headerStyle={{ padding: '12px 20px' }}>
      <div style={{ padding: '16px 20px 20px' }} className="flex flex-col gap-4">
        {isOwner && (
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
        )}
        {error && <div className="text-xs text-(--color-error)">{error}</div>}

        {/* People */}
        <div className="flex flex-col" style={{ gap: 2 }}>
          {analysis.members.map((m) => (
            <div key={m.userId} className="flex items-center" style={{ gap: 10, minHeight: 32 }}>
              <span className="shrink-0 rounded-full" style={{ width: 10, height: 10, background: personColor(m.userId) }} />
              <span className="flex-1 min-w-0 truncate text-[13px] text-(--color-text)">
                {m.email}{m.userId === myId ? ' (you)' : ''}
              </span>
              {m.role === 'owner' || !isOwner ? (
                <span className="text-xs text-(--color-text-muted)" style={{ paddingRight: 4 }}>{m.role === 'owner' ? 'Owner' : m.role === 'editor' ? 'Editor' : 'Viewer'}</span>
              ) : (
                <>
                  <CustomSelect
                    value={m.role}
                    options={ROLE_OPTIONS}
                    onChange={(v) => void run(() => analysisService.setRole(analysisId, m.userId, v as InviteRole))}
                    disabled={busy}
                    style={{ width: 96 }}
                  />
                  <Button variant="ghost" tone="danger" title="Remove" disabled={busy} onClick={() => void run(() => analysisService.removeMember(analysisId, m.userId))} style={{ padding: 6, border: 'none' }}>
                    <TrashIcon size={13} />
                  </Button>
                </>
              )}
            </div>
          ))}
          {analysis.invites.map((inv) => (
            <div key={inv.email} className="flex items-center" style={{ gap: 10, minHeight: 32 }}>
              <span className="shrink-0 rounded-full border border-(--color-border)" style={{ width: 10, height: 10 }} />
              <span className="flex-1 min-w-0 truncate text-[13px] text-(--color-text)">{inv.email}</span>
              <span className="text-xs text-(--color-text-muted)">Invited · {inv.role === 'editor' ? 'Editor' : 'Viewer'}</span>
              <Button variant="ghost" tone="danger" title="Cancel invite" disabled={busy} onClick={() => void run(() => analysisService.cancelInvite(analysisId, inv.email))} style={{ padding: 6, border: 'none' }}>
                <TrashIcon size={13} />
              </Button>
            </div>
          ))}
        </div>

        {/* Editing mode */}
        <div className="flex flex-col" style={{ gap: 8 }}>
          <div className={SECTION_LABEL} style={{ fontSize: 11 }}>Editors can change</div>
          {([
            ['all', "Everyone's drawings"],
            ['own', 'Only their own (applies to the owner too)'],
          ] as [EditMode, string][]).map(([mode, label]) => (
            <RadioOption
              key={mode}
              selected={analysis.editMode === mode}
              disabled={!isOwner || busy}
              onSelect={() => { if (analysis.editMode !== mode) void run(() => analysisService.update(analysisId, { editMode: mode })); }}
              label={label}
            />
          ))}
        </div>

        <div className="flex justify-end">
          <Button variant="filled" onClick={onClose}>Done</Button>
        </div>
      </div>
    </Modal>
  );
}
