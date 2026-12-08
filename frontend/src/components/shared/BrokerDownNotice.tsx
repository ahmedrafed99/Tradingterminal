/**
 * "This broker is not connected": why, and the ways out. Used by the chart, symbol search and the trading panels.
 */
import type { ReactNode } from 'react';
import type { BrokerLink } from '../../utils/brokerLink';
import { reconnect } from '../../services/reconnect';
import { openConnectionSettings } from '../../utils/openConnectionSettings';
import { explainConnectionError } from '../../utils/connectionError';
import { Button } from './Button';
import { UnpluggedIcon } from '../icons/UnpluggedIcon';

const TEXT = 'text-xs leading-relaxed text-(--color-text-medium)';

export function BrokerDownNotice({ link, hint, onOpenSettings, children }: {
  link: BrokerLink;
  /** What adding a login would give, when this broker was never added. */
  hint: string;
  /** Runs before Settings opens, e.g. to close the dialog showing this. */
  onOpenSettings?: () => void;
  /** Further ways out, under the buttons. */
  children?: ReactNode;
}) {
  const { broker, connection, status } = link;
  const connecting = status === 'connecting';
  const failure = connection?.errorMessage ? explainConnectionError(connection.errorMessage, broker.label) : null;

  return (
    <div className="flex flex-col items-center text-center gap-2 p-4 max-w-md mx-auto">
      {connecting
        ? <div className="w-7 h-7 rounded-full border-2 border-(--color-border) border-t-(--color-text) animate-spin" />
        : <UnpluggedIcon className="text-(--color-text-medium)" />}
      <div className="text-base font-semibold text-(--color-text-bright)">
        {connecting ? `Reconnecting to ${broker.label}…` : `${broker.label} is ${connection ? 'disconnected' : 'not connected'}`}
      </div>
      <p className={TEXT}>
        {connecting ? 'This takes a moment.'
          : failure ? `${failure.title}. ${failure.detail}`
          : connection ? 'You disconnected it.' : hint}
      </p>
      {!connecting && (
        <div className="flex flex-wrap justify-center gap-2 mt-3">
          {connection && <Button variant="filled" onClick={() => reconnect(connection)}>Reconnect</Button>}
          <Button
            variant={connection ? 'secondary' : 'filled'}
            onClick={() => { onOpenSettings?.(); openConnectionSettings(); }}
          >
            Connection settings
          </Button>
        </div>
      )}
      {children}
    </div>
  );
}
