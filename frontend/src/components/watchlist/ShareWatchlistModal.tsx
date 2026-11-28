import { useEffect, useState } from 'react';
import { useStore } from '../../store/useStore';
import { Modal } from '../shared/Modal';
import { Button } from '../shared/Button';
import { Checkbox } from '../shared/Checkbox';
import { DIALOG_PANEL_CLASS } from '../shared/NameModal';
import { ShareLinkRow } from '../layoutTemplates/ShareLinkRow';
import { TrashIcon } from '../icons/TrashIcon';
import { INPUT_SURFACE, SECTION_LABEL } from '../../constants/styles';
import { personColor } from '../../analyses/analysisScope';
import { watchlistShareService, watchlistShareUrl, type WatchlistShare } from '../../services/watchlistShareService';
import { setWatchlistIncludeDrawings, shareWatchlist, stopSharingWatchlist } from '../../analyses/watchlistShareSync';
import { errorMessage } from '../../utils/toast';

/**
 * Share window for one of my watchlists (docs/shared/analyses/ → B. Watchlist sharing).
 * Follow only: people get the list and see it change; they can't change it. No roles.
 * Opening it shares the list (so the link exists); "Stop sharing" undoes that.
 */
export function ShareWatchlistModal({ listId, onClose, sample }: {
  listId: string;
  onClose: () => void;
  /** Dev dialog gallery: show this instead of a real share. */
  sample?: { name: string; share: WatchlistShare };
}) {
  const listName = useStore((s) => s.watchlists.find((w) => w.id === listId)?.name);
  const stored = useStore((s) => s.watchlistShares.find((w) => w.id === listId));
  const share = sample?.share ?? stored;
  const name = sample?.name ?? listName ?? '';
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // First open: share the list so there's a link to copy
  useEffect(() => {
    if (sample || stored) return;
    setBusy(true);
    shareWatchlist(listId, false)
      .catch((err) => setError(errorMessage(err)))
      .finally(() => setBusy(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per open
  }, [listId]);

  async function run(action: () => Promise<WatchlistShare | void>) {
    setBusy(true);
    setError(null);
    try {
      const fresh = await action();
      if (fresh && !sample) useStore.getState().upsertWatchlistShare(fresh);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  function invite(e: React.FormEvent) {
    e.preventDefault();
    const value = email.trim();
    if (!value || sample) return;
    void run(() => watchlistShareService.addFollower(listId, value)).then(() => setEmail(''));
  }

  async function stop() {
    if (sample) return;
    setBusy(true);
    try {
      await stopSharingWatchlist(listId);
      onClose();
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  }

  const people = share ? share.followers.length + share.invites.length : 0;

  return (
    <Modal onClose={onClose} title={`Share "${name}"`} className={`${DIALOG_PANEL_CLASS} w-[440px]`} headerStyle={{ padding: '12px 20px' }}>
      <div style={{ padding: '16px 20px 20px' }} className="flex flex-col gap-4">
        <div className="text-xs text-(--color-text-muted)" style={{ lineHeight: 1.5 }}>
          People you share with get this list and see your changes. They can't change it, but they can make their own copy.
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
          <Button type="submit" variant="filled" disabled={busy || !email.trim() || !share}>Share</Button>
        </form>

        <div className="flex flex-col" style={{ gap: 6 }}>
          <div className={SECTION_LABEL} style={{ fontSize: 11 }}>Or send a link (anyone signed in can follow)</div>
          <ShareLinkRow url={share ? watchlistShareUrl(share.linkToken) : null} copyRequest={0} margin="0" />
        </div>

        <div className="flex flex-col" style={{ gap: 4 }}>
          <Checkbox
            checked={!!share?.includeDrawings}
            disabled={busy || !share}
            onChange={(on) => { if (!sample) void run(() => setWatchlistIncludeDrawings(listId, on)); }}
            label={<span className="text-[13px] text-(--color-text)">Include my drawings (view only)</span>}
          />
          <div className="text-[11px] text-(--color-text-muted)" style={{ paddingLeft: 24, lineHeight: 1.5 }}>
            They see each symbol's Default drawings, live. Your other analyses aren't included.
          </div>
        </div>

        {error && <div className="text-xs text-(--color-error)">{error}</div>}

        {people > 0 && share && (
          <div className="flex flex-col" style={{ gap: 2 }}>
            <div className={SECTION_LABEL} style={{ fontSize: 11, marginBottom: 2 }}>Following ({people})</div>
            {share.followers.map((f) => (
              <div key={f.userId} className="flex items-center" style={{ gap: 10, minHeight: 32 }}>
                <span className="shrink-0 rounded-full" style={{ width: 10, height: 10, background: personColor(f.userId) }} />
                <span className="flex-1 min-w-0 truncate text-[13px] text-(--color-text)">{f.email}</span>
                <Button variant="ghost" tone="danger" title="Remove" disabled={busy} onClick={() => void run(() => watchlistShareService.removeFollower(listId, f.userId))} style={{ padding: 6, border: 'none' }}>
                  <TrashIcon size={13} />
                </Button>
              </div>
            ))}
            {share.invites.map((inv) => (
              <div key={inv.email} className="flex items-center" style={{ gap: 10, minHeight: 32 }}>
                <span className="shrink-0 rounded-full border border-(--color-border)" style={{ width: 10, height: 10 }} />
                <span className="flex-1 min-w-0 truncate text-[13px] text-(--color-text)">{inv.email}</span>
                <span className="text-xs text-(--color-text-muted)">Invited</span>
                <Button variant="ghost" tone="danger" title="Cancel invite" disabled={busy} onClick={() => void run(() => watchlistShareService.cancelInvite(listId, inv.email))} style={{ padding: 6, border: 'none' }}>
                  <TrashIcon size={13} />
                </Button>
              </div>
            ))}
          </div>
        )}

        <div className="flex items-center" style={{ gap: 8 }}>
          <Button variant="ghost" tone="danger" disabled={busy || !share} onClick={() => void stop()}>Stop sharing</Button>
          <span className="flex-1" />
          <Button variant="filled" onClick={onClose}>Done</Button>
        </div>
      </div>
    </Modal>
  );
}
