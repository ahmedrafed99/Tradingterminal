import { useEffect, useState } from 'react';
import { Toggle } from '../shared/Toggle';
import { useStore } from '../../store/useStore';
import { Button } from '../shared/Button';
import {
  alertNotifier,
  getDesktopPermission,
  type DesktopPermission,
} from '../../services/alertNotifier';

const SECTION_TITLE = 'text-xs font-medium text-(--color-text) uppercase tracking-wider';
const HINT = 'text-[11px] text-(--color-text-muted)';

const PERMISSION_HINT: Record<DesktopPermission, string | null> = {
  granted: null,
  default: 'Your browser will ask for permission when you turn this on.',
  denied: 'Blocked by your browser. Allow notifications for this site in the browser’s site settings, then turn this on again.',
  unsupported: 'This browser doesn’t support desktop notifications here.',
};

/** Settings → Alerts: how fired price alerts reach you. */
export function AlertsTab() {
  const [settings, setSettings] = useState(alertNotifier.getSettings);
  const [permission, setPermission] = useState<DesktopPermission>(getDesktopPermission);
  const signedIn = useStore((s) => s.user != null);
  const inviteEmails = useStore((s) => s.analysisInviteEmails);
  const setInviteEmails = useStore((s) => s.setAnalysisInviteEmails);
  const confirmDelete = useStore((s) => s.confirmAnalysisDelete);
  const setConfirmDelete = useStore((s) => s.setConfirmAnalysisDelete);

  useEffect(() => alertNotifier.onChange(() => setSettings(alertNotifier.getSettings())), []);

  // Pick up permission changes made in the browser's own settings.
  useEffect(() => {
    const refresh = () => setPermission(getDesktopPermission());
    window.addEventListener('focus', refresh);
    return () => window.removeEventListener('focus', refresh);
  }, []);

  async function handleDesktop(on: boolean) {
    setPermission(await alertNotifier.setDesktop(on));
  }

  const desktopOn = settings.desktop && permission === 'granted';
  const hint = PERMISSION_HINT[permission];

  return (
    <div style={{ padding: '20px 24px 24px' }}>
      <div className={SECTION_TITLE} style={{ marginBottom: 6 }}>Price Alert Notifications</div>
      <p className={HINT} style={{ marginBottom: 16 }}>
        A pop-up message always appears in the app when an alert fires. Choose what else should happen.
      </p>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
        <div>
          <div className="flex items-center justify-between" style={{ gap: 12 }}>
            <Toggle value={settings.sound} onChange={(on) => alertNotifier.setSound(on)} label="Play a sound" className="flex-1" />
            <Button variant="ghost" onClick={() => alertNotifier.previewSound()}>Test</Button>
          </div>
          <p className={HINT} style={{ marginTop: 4 }}>Uses the volume set in the Sound tab.</p>
        </div>

        <div>
          <Toggle
            value={desktopOn}
            onChange={handleDesktop}
            disabled={permission === 'unsupported'}
            label="Show a desktop notification"
          />
          <p className={HINT} style={{ marginTop: 4 }}>
            {hint ?? 'Appears even when this tab is in the background.'}
          </p>
        </div>
      </div>

      {signedIn && (
        <>
          <div className={SECTION_TITLE} style={{ margin: '28px 0 12px' }}>Analyses</div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
            <div>
              <Toggle value={inviteEmails} onChange={setInviteEmails} label="Email me when someone shares an analysis with me" />
              <p className={HINT} style={{ marginTop: 4 }}>A message always appears in the app as well.</p>
            </div>
            <div>
              <Toggle value={confirmDelete} onChange={setConfirmDelete} label="Ask before deleting an analysis" />
              <p className={HINT} style={{ marginTop: 4 }}>Deleting or leaving a shared analysis always asks.</p>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
