import { useState } from 'react';
import type { ConnectionProfile } from '../../store/slices/connectionSlice';
import { useStore } from '../../store/useStore';
import { brokerIdOf, getBroker, groupByBroker, type BrokerInfo } from '../../constants/brokers';
import { BrokerHeading } from '../shared/BrokerHeading';
import { TestnetTag } from '../shared/TestnetTag';
import { Button } from '../shared/Button';
import { TrashIcon } from '../icons/TrashIcon';
import { PencilIcon } from '../icons/PencilIcon';
import { ConnectionNameInput } from './ConnectionNameInput';
import { explainConnectionError } from '../../utils/connectionError';

interface RowActions {
  onConnect: (conn: ConnectionProfile) => void;
  onDisconnect: (conn: ConnectionProfile) => void;
  onRename: (conn: ConnectionProfile, name: string) => void;
  onRemove: (conn: ConnectionProfile) => void;
}

const DOT: Record<ConnectionProfile['status'], string> = {
  connected: 'bg-emerald-400',
  connecting: 'bg-yellow-400 animate-pulse',
  error: 'bg-red-400',
  disconnected: 'bg-(--color-text-dim)',
};

/** The saved connections, one block per exchange; a testnet sits under its exchange. */
export function ConnectionList({ connections, busy, ...actions }: {
  connections: ConnectionProfile[];
  busy: Record<string, boolean>;
} & RowActions) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {groupByBroker(connections).map(({ broker, items: rows }) => (
        <div key={broker.id}>
          <BrokerHeading broker={broker} className="text-sm" style={{ marginBottom: 8 }} />
          <div className="border border-(--color-border) rounded-lg overflow-hidden divide-y divide-(--color-border)">
            {rows.map((conn) => (
              <ConnectionRow key={conn.id} conn={conn} broker={getBroker(brokerIdOf(conn))!} busy={busy[conn.id] ?? false} {...actions} />
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

function ConnectionRow({ conn, broker, busy, onConnect, onDisconnect, onRename, onRemove }: {
  conn: ConnectionProfile;
  broker: BrokerInfo;
  busy: boolean;
} & RowActions) {
  const [renaming, setRenaming] = useState(false);
  const account = useStore((s) => s.accounts.find((a) => a.connectionId === conn.id));
  // Wallet and key logins are told apart by their account's name
  const keyed = broker.login === 'wallet-key' || broker.login === 'api-credentials';
  const accountName = keyed ? account?.name : undefined;
  const warnings = conn.status === 'connected' ? account?.warnings ?? [] : [];
  const usesApiKey = broker.login === 'api-key';
  // Disconnected, the account's name is gone: show the wallet's short address
  const wallet = broker.login === 'wallet-key' ? conn.id.split(':')[1] : undefined;
  const shortWallet = wallet && `${wallet.slice(0, 6)}…${wallet.slice(-4)}`;
  const name = conn.label ?? accountName ?? (usesApiKey ? conn.userName : shortWallet ?? broker.label);
  const failure = conn.status === 'error' && conn.errorMessage ? explainConnectionError(conn.errorMessage, broker.label) : null;

  return (
    <div className="flex items-center gap-3" style={{ padding: '10px 14px' }}>
      <span className={`shrink-0 w-2 h-2 rounded-full ${DOT[conn.status]}`} />
      <div className="flex-1 min-w-0">
        {renaming ? (
          <ConnectionNameInput
            initial={conn.label ?? ''}
            placeholder={name}
            onSave={(next) => { setRenaming(false); onRename(conn, next); }}
            onCancel={() => setRenaming(false)}
          />
        ) : (
          <span className="text-sm text-(--color-text-bright) font-medium">
            {name}
            {conn.label && usesApiKey && <span className="text-(--color-text-dim) font-normal"> ({conn.userName})</span>}
          </span>
        )}
        {broker.testnetOf && <TestnetTag className="ml-3" name={broker.testnetName} />}
        {usesApiKey && (
          <span className="text-xs text-(--color-text-dim) ml-3">{conn.baseUrl.replace('https://', '')}</span>
        )}
        {conn.status === 'disconnected' && (
          <span className="text-xs text-(--color-text-medium) ml-3">Not connected</span>
        )}
        {/* A failed rename or disconnect leaves the connection as it was */}
        {conn.errorMessage && !failure && (
          <span className="text-xs text-(--color-error) ml-3">{conn.errorMessage}</span>
        )}
        {failure && (
          <p className="text-xs leading-relaxed" style={{ marginTop: 2 }}>
            <span className="text-(--color-error) font-medium">{failure.title}.</span>{' '}
            <span className="text-(--color-text-medium)">{failure.detail}</span>
          </p>
        )}
        {warnings.map((warning) => (
          <p key={warning} className="text-xs text-(--color-warning)" style={{ marginTop: 4 }}>{warning}</p>
        ))}
      </div>
      <div className="flex items-center gap-2 shrink-0">
        {conn.status === 'connected' ? (
          <Button variant="ghost" tone="danger" onClick={() => onDisconnect(conn)} disabled={busy}>
            {busy ? '…' : 'Disconnect'}
          </Button>
        ) : (
          <Button variant="ghost" onClick={() => onConnect(conn)} disabled={busy}>
            {busy ? '…' : conn.status === 'error' ? 'Reconnect' : 'Connect'}
          </Button>
        )}
        <Button variant="ghost" onClick={() => setRenaming(true)} disabled={busy || conn.status === 'connecting'} style={{ padding: '4px 8px' }} title="Rename">
          <PencilIcon />
        </Button>
        <Button variant="ghost" tone="danger" onClick={() => onRemove(conn)} disabled={busy} style={{ padding: '4px 8px' }} title="Remove">
          <TrashIcon />
        </Button>
      </div>
    </div>
  );
}
