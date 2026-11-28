import { useEffect, useRef, useState } from 'react';
import { useStore } from '../../store/useStore';
import { Modal } from '../shared/Modal';
import { Button } from '../shared/Button';
import { LayoutIcon } from '../icons/LayoutIcon';
import { getLayout } from '../../constants/chartLayouts';
import { layoutTemplateService } from '../../services/layoutTemplateService';
import { isRollingContract, summarizeSnapshot, upgradeSnapshot, type LayoutSnapshot } from '../../layoutTemplates/snapshot';
import { copySharedSnapshot, viewSharedSnapshot } from '../../layoutTemplates/templateActions';
import { DIALOG_PANEL_CLASS as LAYOUT_MODAL_CLASS } from '../shared/NameModal';

const PARAM = 'layout';
/** Holds the token while a guest signs in (survives the refresh a Google sign-in does). */
const PENDING_KEY = 'pending-shared-layout';

function readPending(): string | null {
  try { return sessionStorage.getItem(PENDING_KEY); } catch { return null; }
}
function writePending(token: string | null) {
  try {
    if (token) sessionStorage.setItem(PENDING_KEY, token);
    else sessionStorage.removeItem(PENDING_KEY);
  } catch { /* storage blocked: the link just needs reopening after sign-in */ }
}

/**
 * Opening a share link (?layout=<token>) asks whether to view the layout or save a copy.
 * Saved layouts are account-only: a guest is asked to sign in first, then the prompt appears.
 */
export function SharedLayoutPrompt() {
  const loaded = useStore((s) => s.layoutTemplatesLoaded);
  const identityLoaded = useStore((s) => s.identityLoaded);
  const signedIn = useStore((s) => s.user !== null);
  const connected = useStore((s) => s.connected);
  const addToast = useStore((s) => s.addToast);
  const openAuthModal = useStore((s) => s.openAuthModal);
  const [token] = useState<string | null>(() => {
    // Move the token out of the address bar so a refresh doesn't ask again
    const url = new URL(window.location.href);
    const fromUrl = url.searchParams.get(PARAM);
    if (fromUrl) {
      url.searchParams.delete(PARAM);
      window.history.replaceState(window.history.state, '', url.toString());
      writePending(fromUrl);
    }
    return fromUrl ?? readPending();
  });
  const [shared, setShared] = useState<{ name: string; snapshot: LayoutSnapshot } | null>(null);
  const handled = useRef(false);

  // Guest: ask to sign in (once); the token waits in sessionStorage
  useEffect(() => {
    if (!token || !identityLoaded || signedIn) return;
    addToast({ kind: 'info', title: 'Sign in to open this shared layout', duration: 6000 });
    openAuthModal();
  }, [token, identityLoaded, signedIn, addToast, openAuthModal]);

  useEffect(() => {
    if (!token || !loaded || !signedIn || handled.current) return;
    handled.current = true;
    writePending(null);
    layoutTemplateService
      .getShared(token)
      .then((s) => setShared({ name: s.name, snapshot: upgradeSnapshot(s.snapshot, s.schemaVersion) }))
      .catch((err) => addToast({
        kind: 'error', title: "Couldn't open the shared layout", detail: err instanceof Error ? err.message : String(err), duration: 6000,
      }));
  }, [token, loaded, signedIn, addToast]);

  if (!shared) return null;
  const needsBroker = !connected && shared.snapshot.chartPanes.some((p) => isRollingContract(p.contract));
  const close = () => setShared(null);

  return (
    <Modal onClose={close} title="Shared layout" className={`${LAYOUT_MODAL_CLASS} w-[420px]`} headerStyle={{ padding: '12px 20px' }}>
      <div style={{ padding: '16px 20px 20px' }}>
        <div className="flex items-center" style={{ gap: 12 }}>
          <span className="text-(--color-text-muted) flex"><LayoutIcon layout={getLayout(shared.snapshot.layoutId)} size={28} /></span>
          <div className="min-w-0">
            <div className="text-(--color-text) font-medium truncate" style={{ fontSize: 14 }}>{shared.name}</div>
            <div className="text-(--color-text-muted)" style={{ fontSize: 12 }}>{summarizeSnapshot(shared.snapshot)}</div>
          </div>
        </div>
        {needsBroker && (
          <p className="text-(--color-text-muted)" style={{ fontSize: 12, margin: '14px 0 0' }}>
            Some charts show futures. They stay empty until you connect a broker account.
          </p>
        )}
        <div className="flex justify-end" style={{ gap: 8, marginTop: 20 }}>
          <Button variant="ghost" onClick={() => { viewSharedSnapshot(shared.snapshot); close(); }}>View</Button>
          <Button variant="filled" onClick={() => { copySharedSnapshot(shared.name, shared.snapshot); close(); }}>Make a copy</Button>
        </div>
      </div>
    </Modal>
  );
}
