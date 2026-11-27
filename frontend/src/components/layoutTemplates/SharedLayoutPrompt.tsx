import { useEffect, useState } from 'react';
import { useStore } from '../../store/useStore';
import { Modal } from '../shared/Modal';
import { Button } from '../shared/Button';
import { LayoutIcon } from '../icons/LayoutIcon';
import { getLayout } from '../../constants/chartLayouts';
import { layoutTemplateService } from '../../services/layoutTemplateService';
import { isRollingContract, summarizeSnapshot, upgradeSnapshot, type LayoutSnapshot } from '../../layoutTemplates/snapshot';
import { copySharedSnapshot, viewSharedSnapshot } from '../../layoutTemplates/templateActions';
import { LAYOUT_MODAL_CLASS } from './LayoutNameModal';

const PARAM = 'layout';

/** Opening a share link (?layout=<token>) asks whether to view the layout or save a copy. */
export function SharedLayoutPrompt() {
  const loaded = useStore((s) => s.layoutTemplatesLoaded);
  const connected = useStore((s) => s.connected);
  const addToast = useStore((s) => s.addToast);
  const [shared, setShared] = useState<{ name: string; snapshot: LayoutSnapshot } | null>(null);

  useEffect(() => {
    if (!loaded) return;
    const url = new URL(window.location.href);
    const token = url.searchParams.get(PARAM);
    if (!token) return;
    // Drop the token from the address bar so a refresh doesn't ask again
    url.searchParams.delete(PARAM);
    window.history.replaceState(window.history.state, '', url.toString());
    layoutTemplateService
      .getShared(token)
      .then((s) => setShared({ name: s.name, snapshot: upgradeSnapshot(s.snapshot, s.schemaVersion) }))
      .catch((err) => addToast({
        kind: 'error', title: "Couldn't open the shared layout", detail: err instanceof Error ? err.message : String(err), duration: 6000,
      }));
  }, [loaded, addToast]);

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
