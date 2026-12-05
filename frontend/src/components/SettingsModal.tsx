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
import { ConnectionList } from './settings/ConnectionList';
import { AddConnectionPanel } from './settings/AddConnectionPanel';
import { connectSavedProfile } from '../services/savedLogin';
import { brokerIdOf } from '../constants/brokers';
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
      releaseBrokerFeed(conn.id, brokerIdOf(conn));
      await authService.disconnect(conn.id);
      // Only close the browser WS if no other connections remain
      const remaining = connections.filter((c) => c.id !== conn.id && c.status === 'connected');
      if (remaining.length === 0) {
        await realtimeService.disconnect().catch(() => {});
      }
      updateConnection(conn.id, { status: 'disconnected', errorMessage: undefined });
    } catch {
      resumeBrokerFeed(brokerIdOf(conn));
      updateConnection(conn.id, { errorMessage: 'Could not disconnect' });
    } finally {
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
      if (!saved) throw new Error('Login wasn\'t saved. Remove it and add it again.');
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

  async function handleRename(conn: ConnectionProfile, name: string) {
    try {
      await authService.rename(conn.id, name);
      updateConnection(conn.id, { label: name || undefined, errorMessage: undefined });
      // Some brokers name the account after the connection
      setAccounts(await accountService.searchAccounts());
    } catch {
      updateConnection(conn.id, { errorMessage: 'Could not rename' });
    }
  }

  async function handleRemove(conn: ConnectionProfile) {
    setActionLoading((p) => ({ ...p, [conn.id]: true }));
    try {
      if (conn.status === 'connected') {
        releaseBrokerFeed(conn.id, brokerIdOf(conn));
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
                      <ConnectionList
                        connections={connections}
                        busy={actionLoading}
                        onConnect={handleReconnect}
                        onDisconnect={handleDisconnect}
                        onRename={handleRename}
                        onRemove={handleRemove}
                      />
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
