import { useState, useEffect } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { authService } from '../services/authService';
import { accountService } from '../services/accountService';
import { realtimeService, releaseBrokerFeed, resumeBrokerFeed } from '../services/realtimeService';
import { credentialService } from '../services/credentialService';
import { useStore } from '../store/useStore';
import type { ConnectionProfile } from '../store/slices/connectionSlice';
import { DatabaseTab } from './settings/DatabaseTab';
import { useIsAdmin } from '../hooks/useIsAdmin';
import { SoundTab } from './settings/SoundTab';
import { AlertsTab } from './settings/AlertsTab';
import { ShortcutsTab } from './settings/ShortcutsTab';
import { RecordingTab } from './settings/RecordingTab';
import { CopyTradingTab } from './settings/CopyTradingTab';
import { TradingTab } from './settings/TradingTab';
import { Modal } from './shared/Modal';
import { SymbolLogo } from './shared/SymbolLogo';
import { TrashIcon } from './icons/TrashIcon';
import { AddConnectionPanel } from './settings/AddConnectionPanel';
import { connectSavedProfile } from '../services/savedLogin';
import { brokerIdOf, getBroker } from '../constants/brokers';
import { Button } from './shared/Button';
import { optionState } from '../constants/styles';

type SettingsTab = 'datafeed' | 'database' | 'sound' | 'alerts' | 'shortcuts' | 'recording' | 'copytrading' | 'trading';

const TABS: { id: SettingsTab; label: string }[] = [
  { id: 'datafeed', label: 'Data Feed' },
  { id: 'database', label: 'Database' },
  { id: 'sound', label: 'Sound' },
  { id: 'alerts', label: 'Alerts' },
  { id: 'shortcuts', label: 'Shortcuts' },
  { id: 'recording', label: 'Recording' },
  { id: 'copytrading', label: 'Copy Trading' },
  { id: 'trading', label: 'Trading' },
];

const INPUT_CLS = 'w-full bg-(--color-input) border border-(--color-border) rounded-lg text-sm text-(--color-text-bright) placeholder-(--color-text-dim) focus:outline-none focus:border-(--color-accent)/50 transition-all disabled:opacity-50';

/** Server-wide tools only the app admin can use. */
const ADMIN_TABS = new Set<SettingsTab>(['database']);

export function SettingsModal() {
  const isAdmin = useIsAdmin();
  const {
    settingsOpen, setSettingsOpen, settingsInitialTab, setSettingsInitialTab,
    connections, removeConnection, updateConnection,
    setAccounts,
    conditionServerUrl, setConditionServerUrl,
  } = useStore(useShallow((s) => ({
    settingsOpen: s.settingsOpen,
    setSettingsOpen: s.setSettingsOpen,
    settingsInitialTab: s.settingsInitialTab,
    setSettingsInitialTab: s.setSettingsInitialTab,
    connections: s.connections,
    removeConnection: s.removeConnection,
    updateConnection: s.updateConnection,
    setAccounts: s.setAccounts,
    conditionServerUrl: s.conditionServerUrl,
    setConditionServerUrl: s.setConditionServerUrl,
  })));

  // Wallet-key brokers have a live and a test network: say which one is connected
  const walletNetwork = useStore((s) => {
    const account = s.accounts.find((a) => getBroker(a.exchange)?.login === 'wallet-key');
    return account && (account.simulated ? 'Testnet' : 'Live');
  });

  const [tab, setTab] = useState<SettingsTab>('datafeed');
  const [condUrl, setCondUrl] = useState(conditionServerUrl);
  const [addOpen, setAddOpen] = useState(false);

  // Per-connection action loading state
  const [actionLoading, setActionLoading] = useState<Record<string, boolean>>({});

  useEffect(() => { setCondUrl(conditionServerUrl); }, [conditionServerUrl]);

  useEffect(() => {
    if (settingsOpen && settingsInitialTab) {
      setTab(settingsInitialTab as SettingsTab);
      setSettingsInitialTab(null);
    }
  }, [settingsOpen, settingsInitialTab]);

  if (!settingsOpen) return null;

  async function handleDisconnect(conn: ConnectionProfile) {
    setActionLoading((p) => ({ ...p, [conn.id]: true }));
    try {
      releaseBrokerFeed(brokerIdOf(conn));
      await authService.disconnect(conn.id);
      // Only close the browser WS if no other connections remain
      const remaining = connections.filter((c) => c.id !== conn.id && c.status === 'connected');
      if (remaining.length === 0) {
        await realtimeService.disconnect().catch(() => {});
      }
    } catch { /* ignore */ } finally {
      removeConnection(conn.id);
      const accounts = await accountService.searchAccounts().catch(() => []);
      setAccounts(accounts);
      setActionLoading((p) => ({ ...p, [conn.id]: false }));
    }
  }

  async function handleReconnect(conn: ConnectionProfile) {
    setActionLoading((p) => ({ ...p, [conn.id]: true }));
    updateConnection(conn.id, { status: 'connecting', errorMessage: undefined });
    try {
      const profiles = await credentialService.loadAll();
      const saved = profiles.find((p) => p.id === conn.id);
      if (!saved) throw new Error('No saved credentials for this connection');
      await connectSavedProfile(saved);
      resumeBrokerFeed(brokerIdOf(conn));
      updateConnection(conn.id, { status: 'connected', errorMessage: undefined });
      const accounts = await accountService.searchAccounts();
      setAccounts(accounts);
    } catch (err) {
      updateConnection(conn.id, { status: 'error', errorMessage: err instanceof Error ? err.message : 'Failed' });
    } finally {
      setActionLoading((p) => ({ ...p, [conn.id]: false }));
    }
  }

  async function handleRemove(conn: ConnectionProfile) {
    setActionLoading((p) => ({ ...p, [conn.id]: true }));
    try {
      if (conn.status === 'connected') {
        releaseBrokerFeed(brokerIdOf(conn));
        await authService.disconnect(conn.id).catch(() => {});
      }
      await credentialService.remove(conn.id).catch(() => {});
    } finally {
      removeConnection(conn.id);
      const accounts = await accountService.searchAccounts().catch(() => []);
      setAccounts(accounts);
      setActionLoading((p) => ({ ...p, [conn.id]: false }));
    }
  }

  return (
    <Modal
      onClose={() => setSettingsOpen(false)}
      backdropClassName="!items-start"
      className="w-screen h-screen flex flex-col bg-(--color-surface) border-x border-(--color-border) shadow-2xl overflow-hidden"
      style={{ marginTop: 0 }}
      title="Settings"
      headerStyle={{ padding: '12px 24px' }}
    >

      {/* Body: sidebar + content */}
      <div className="flex flex-1 overflow-hidden">
        {/* Sidebar */}
        <div className="border-r border-(--color-border)/30 shrink-0 overflow-y-auto" style={{ width: 180, padding: '12px 8px' }}>
          {TABS.filter((t) => isAdmin || !ADMIN_TABS.has(t.id)).map((t) => (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              className={`w-full text-left text-sm font-medium rounded-lg transition-colors cursor-pointer ${optionState(tab === t.id)} ${
                tab === t.id ? '' : 'text-(--color-text)'
              }`}
              style={{ padding: '8px 12px', marginBottom: 2 }}
            >
              {t.label}
            </button>
          ))}
        </div>

        {/* Content */}
        <div className="flex-1 flex flex-col overflow-hidden">
          <div className="overflow-y-auto flex-1 scrollbar-thin">

            {tab === 'datafeed' && (
              <div style={{ padding: '24px 32px', maxWidth: 720 }}>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>

                  {/* Connections list */}
                  <div>
                    <div className="text-xs font-medium text-(--color-text) uppercase tracking-wider" style={{ marginBottom: 12 }}>Connections</div>

                    {connections.length === 0 ? (
                      <p className="text-sm text-(--color-text-dim)" style={{ padding: '12px 0' }}>No connections. Add one below.</p>
                    ) : (
                      <div className="border border-(--color-border) rounded-lg overflow-hidden">
                        {connections.map((conn, i) => {
                          const isLast = i === connections.length - 1;
                          const busy = actionLoading[conn.id] ?? false;
                          const dotCls = conn.status === 'connected'
                            ? 'bg-emerald-400'
                            : conn.status === 'connecting'
                            ? 'bg-yellow-400 animate-pulse'
                            : conn.status === 'error'
                            ? 'bg-red-400'
                            : 'bg-(--color-text-dim)';
                          const broker = getBroker(brokerIdOf(conn))!;
                          const usesApiKey = broker.login === 'api-key';
                          const name = conn.label ?? (usesApiKey ? conn.userName : broker.label);
                          return (
                            <div
                              key={conn.id}
                              className={`flex items-center gap-3 ${!isLast ? 'border-b border-(--color-border)' : ''}`}
                              style={{ padding: '10px 14px' }}
                            >
                              <span className={`shrink-0 w-2 h-2 rounded-full ${dotCls}`} />
                              <SymbolLogo src={broker.logo} label={broker.label} size={20} round={false} />
                              <div className="flex-1 min-w-0">
                                <span className="text-sm text-(--color-text-bright) font-medium">
                                  {name}
                                  {conn.label && <span className="text-(--color-text-dim) font-normal"> ({conn.userName})</span>}
                                </span>
                                {usesApiKey && (
                                  <span className="text-xs text-(--color-text-dim) ml-3">{conn.baseUrl.replace('https://', '')}</span>
                                )}
                                {broker.login === 'wallet-key' && conn.status === 'connected' && walletNetwork && (
                                  <span className="text-xs text-(--color-text-dim) ml-3">{walletNetwork}</span>
                                )}
                                {conn.errorMessage && (
                                  <span className="text-xs text-(--color-error) ml-3">{conn.errorMessage}</span>
                                )}
                              </div>
                              <div className="flex items-center gap-2 shrink-0">
                                {conn.status === 'connected' ? (
                                  <Button variant="ghost" tone="danger" onClick={() => handleDisconnect(conn)} disabled={busy}>
                                    {busy ? '…' : 'Disconnect'}
                                  </Button>
                                ) : (
                                  <Button variant="ghost" onClick={() => handleReconnect(conn)} disabled={busy}>
                                    {busy ? '…' : 'Connect'}
                                  </Button>
                                )}
                                <Button variant="ghost" tone="danger" onClick={() => handleRemove(conn)} disabled={busy} style={{ padding: '4px 8px' }} title="Remove">
                                  <TrashIcon />
                                </Button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* Add Connection */}
                  <div>
                    {addOpen ? (
                      <AddConnectionPanel onClose={() => setAddOpen(false)} />
                    ) : (
                      <Button variant="ghost" onClick={() => setAddOpen(true)}>
                        + Add Connection
                      </Button>
                    )}
                  </div>

                  {/* Condition server URL */}
                  <div>
                    <div className="text-xs font-medium text-(--color-text) uppercase tracking-wider" style={{ marginBottom: 10 }}>Condition Server</div>
                    <label className="block" style={{ maxWidth: 340 }}>
                      <span className="block text-xs text-(--color-text-medium)" style={{ marginBottom: 6 }}>URL</span>
                      <input
                        type="text"
                        value={condUrl}
                        onChange={(e) => setCondUrl(e.target.value)}
                        onBlur={() => setConditionServerUrl(condUrl.trim())}
                        placeholder={window.location.origin}
                        className={INPUT_CLS}
                        style={{ padding: '10px 14px' }}
                      />
                    </label>
                    <span className="block text-[11px] text-(--color-text-muted)" style={{ marginTop: 6 }}>Defaults to this site's server. Set another URL only to use a separate condition server.</span>
                  </div>

                </div>
              </div>
            )}

            {tab !== 'datafeed' && (
              <div style={{ maxWidth: 720, padding: '24px 32px' }}>
                {tab === 'database' && isAdmin && <DatabaseTab />}
                {tab === 'sound' && <SoundTab />}
                {tab === 'alerts' && <AlertsTab />}
                {tab === 'shortcuts' && <ShortcutsTab />}
                {tab === 'recording' && <RecordingTab />}
                {tab === 'copytrading' && <CopyTradingTab />}
                {tab === 'trading' && <TradingTab />}
              </div>
            )}
          </div>
        </div>
      </div>
    </Modal>
  );
}
