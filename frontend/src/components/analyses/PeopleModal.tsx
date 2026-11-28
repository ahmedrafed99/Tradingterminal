import { useMemo, useState } from 'react';
import { useStore } from '../../store/useStore';
import { Modal } from '../shared/Modal';
import { Button } from '../shared/Button';
import { ConfirmModal } from '../shared/ConfirmModal';
import { DIALOG_PANEL_CLASS } from '../shared/NameModal';
import { personColor } from '../../analyses/analysisScope';
import { removePersonFromAll } from '../../analyses/sharedSync';
import { showToast, errorMessage } from '../../utils/toast';

interface Person {
  userId: number;
  email: string;
  analyses: string[];
  editor: number;
  viewer: number;
}

/** Everyone the user shares analyses with: how many each has, and "Remove from all". */
export function PeopleModal({ onClose }: { onClose: () => void }) {
  const shared = useStore((s) => s.sharedAnalyses);
  const myId = useStore((s) => s.user?.id ?? null);
  const [confirm, setConfirm] = useState<Person | null>(null);
  const [busy, setBusy] = useState(false);

  const people = useMemo(() => {
    const map = new Map<number, Person>();
    for (const a of shared) {
      if (a.ownerId !== myId) continue;
      for (const m of a.members) {
        if (m.role === 'owner') continue;
        const p = map.get(m.userId) ?? { userId: m.userId, email: m.email, analyses: [], editor: 0, viewer: 0 };
        p.analyses.push(a.name);
        if (m.role === 'editor') p.editor += 1; else p.viewer += 1;
        map.set(m.userId, p);
      }
    }
    return [...map.values()].sort((a, b) => b.analyses.length - a.analyses.length || a.email.localeCompare(b.email));
  }, [shared, myId]);

  async function removeAll(p: Person) {
    setBusy(true);
    try {
      const n = await removePersonFromAll(p.userId);
      showToast('success', `Removed ${p.email} from ${n} ${n === 1 ? 'analysis' : 'analyses'}`);
    } catch (err) {
      showToast('error', "Couldn't remove", errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  const roleSummary = (p: Person) => [p.editor && `Editor on ${p.editor}`, p.viewer && `Viewer on ${p.viewer}`].filter(Boolean).join(' · ');

  return (
    <Modal onClose={onClose} title="People you share with" className={`${DIALOG_PANEL_CLASS} w-[460px] max-h-[75vh]`} headerStyle={{ padding: '12px 20px' }}>
      <div style={{ padding: '12px 20px 20px' }} className="flex flex-col min-h-0">
        {people.length === 0 ? (
          <div className="text-xs text-(--color-text-muted)" style={{ padding: '12px 0', lineHeight: 1.5 }}>
            You aren't sharing any analyses yet. Use Share on an analysis, or select several and share them together.
          </div>
        ) : (
          <div className="flex flex-col overflow-y-auto scrollbar-thin" style={{ gap: 2 }}>
            {people.map((p) => (
              <div key={p.userId} className="flex items-center" style={{ gap: 10, minHeight: 44 }}>
                <span className="shrink-0 rounded-full" style={{ width: 10, height: 10, background: personColor(p.userId) }} />
                <div className="flex-1 min-w-0">
                  <div className="text-[13px] text-(--color-text) truncate">{p.email}</div>
                  <div className="text-[11px] text-(--color-text-muted) truncate" title={p.analyses.join(', ')}>
                    {p.analyses.length} {p.analyses.length === 1 ? 'analysis' : 'analyses'} · {roleSummary(p)}
                  </div>
                </div>
                <Button variant="ghost" tone="danger" disabled={busy} onClick={() => setConfirm(p)}>Remove from all</Button>
              </div>
            ))}
          </div>
        )}
        <div className="flex justify-end" style={{ marginTop: 16 }}>
          <Button variant="filled" onClick={onClose}>Done</Button>
        </div>
      </div>
      {confirm && (
        <ConfirmModal
          title="Remove from all"
          message={<>Remove <b>{confirm.email}</b> from all {confirm.analyses.length} of your analyses they can see? They'll lose access right away.</>}
          confirmLabel="Remove"
          danger
          onConfirm={() => void removeAll(confirm)}
          onClose={() => setConfirm(null)}
        />
      )}
    </Modal>
  );
}
