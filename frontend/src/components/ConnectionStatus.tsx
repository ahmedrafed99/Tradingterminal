/**
 * Top bar connection status of the broker the user is on (see selectedLink).
 */
import { useShallow } from 'zustand/react/shallow';
import { useStore } from '../store/useStore';
import { selectedLink, warnsInStatus, type BrokerLink } from '../utils/brokerLink';
import { selectActiveContract } from '../store/chartSelectors';
import { IS_DEMO } from '../adapters/demo/index';
import { openConnectionSettings } from '../utils/openConnectionSettings';

export function ConnectionStatus() {
  const connected = useStore((s) => s.connected);
  const link = useStore(useShallow((s) =>
    selectedLink(s.connections, s.accounts.find((a) => a.id === s.activeAccountId), selectActiveContract(s))
      ?? { broker: undefined, status: undefined }));

  const loaded = useStore((s) => s.connectionsLoaded);
  const hasAccount = useStore((s) => s.accounts.some((a) => a.id === s.activeAccountId));
  const down = !IS_DEMO && loaded && link.broker && warnsInStatus(link as BrokerLink, hasAccount) ? link : null;
  const up = down ? false
    : link.broker ? link.status === 'connected' || IS_DEMO || (loaded && !!link.broker.publicData)
    : connected;
  const starting = !up && !loaded;
  const dot = up ? 'bg-emerald-400' : down || starting ? 'bg-(--color-warning)' : 'bg-red-400';
  const text = up ? 'Connected'
    : starting ? 'Connecting…'
    : !down ? 'Disconnected'
    : down.status === 'connecting' ? `Reconnecting ${down.broker!.label}…` : `${down.broker!.label} disconnected`;

  return (
    <div className="flex items-center gap-1.5 cursor-pointer" onClick={openConnectionSettings} title="Connection settings">
      <span className={`w-1.5 h-1.5 rounded-full ${dot}`} />
      <span className="text-xs text-(--color-text-muted) whitespace-nowrap">{text}</span>
    </div>
  );
}
