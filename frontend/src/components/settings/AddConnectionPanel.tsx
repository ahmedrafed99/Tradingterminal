import { useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { authService } from '../../services/authService';
import { accountService } from '../../services/accountService';
import { resumeBrokerFeed } from '../../services/realtimeService';
import { credentialService, type CredentialProfile } from '../../services/credentialService';
import { useStore } from '../../store/useStore';
import { MAIN_BROKERS, PROJECTX_ID, getBroker } from '../../constants/brokers';
import { Button } from '../shared/Button';
import { Checkbox } from '../shared/Checkbox';
import { SymbolLogo } from '../shared/SymbolLogo';

const DEFAULT_BASE_URL = 'https://api.topstepx.com';
const NETWORKS = [{ isTestnet: true }, { isTestnet: false }];
const INPUT_CLS = 'w-full bg-(--color-input) border border-(--color-border) rounded-lg text-sm text-(--color-text-bright) placeholder-(--color-text-dim) focus:outline-none focus:border-(--color-text-dim) transition-all disabled:opacity-50';

function Field({ label, hint, ...input }: { label: string; hint?: string } & React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <label className="block">
      <span className="block text-xs text-(--color-text-medium)" style={{ marginBottom: 6 }}>
        {label} {hint && <span className="text-(--color-text-dim)">({hint})</span>}
      </span>
      <input {...input} className={INPUT_CLS} style={{ padding: '10px 14px' }} />
    </label>
  );
}

/** "New connection": pick a broker, then sign in the way that broker asks for. */
export function AddConnectionPanel({ onClose }: { onClose: () => void }) {
  const { addConnection, updateConnection, setAccounts, rememberCredentials, setRememberCredentials } = useStore(useShallow((s) => ({
    addConnection: s.addConnection,
    updateConnection: s.updateConnection,
    setAccounts: s.setAccounts,
    rememberCredentials: s.rememberCredentials,
    setRememberCredentials: s.setRememberCredentials,
  })));

  const signedIn = useStore((s) => s.user != null);
  const openAuthModal = useStore((s) => s.openAuthModal);

  const [brokerId, setBrokerId] = useState(PROJECTX_ID);
  const [userName, setUserName] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [label, setLabel] = useState('');
  const [url, setUrl] = useState(DEFAULT_BASE_URL);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [isTestnet, setIsTestnet] = useState(true);
  const [walletKey, setWalletKey] = useState('');
  /** What was typed in an `api-credentials` broker's boxes. */
  const [keys, setKeys] = useState<Record<string, string>>({});

  const broker = getBroker(brokerId)!;
  const oauth = broker.login === 'oauth';
  const wallet = broker.login === 'wallet-key';
  const credentials = broker.login === 'api-credentials';
  /** The server holds these logins and names the connection itself. */
  const keyed = wallet || credentials;
  const fields = broker.credentialFields ?? [];
  const complete = wallet ? !!walletKey.trim() : fields.every((f) => keys[f.key]?.trim());

  async function connectWithKeys() {
    setError(null);
    setBusy(true);
    const exchange = (isTestnet && broker.testnetId) || broker.id;
    const name = label.trim() || undefined;
    try {
      // The server names the connection after the account, so the row is added once it answers
      const typed = wallet
        ? { privateKey: walletKey.trim() }
        : Object.fromEntries(fields.map((f) => [f.key, keys[f.key].trim()]));
      const id = await authService.connectKeys(exchange, typed, rememberCredentials, name);
      addConnection({ id, exchange, userName: id, label: name, baseUrl: '', status: 'connected' });
      // Not remembering: drop a key saved earlier, so a reload can't bring it back
      if (!rememberCredentials) await credentialService.remove(id).catch(() => {});
      resumeBrokerFeed(exchange);
      setAccounts(await accountService.searchAccounts());
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Connection failed');
    } finally {
      setBusy(false);
    }
  }

  /** Leaves the app for the broker's approval page; the callback page finishes the login. */
  async function loginOnBrokerSite() {
    setError(null);
    setBusy(true);
    try {
      window.location.href = await authService.ctraderLoginUrl();
    } catch (err) {
      setError(err instanceof Error ? err.message : `${broker.label} login is unavailable`);
      setBusy(false);
    }
  }

  async function connectWithApiKey() {
    setError(null);
    setBusy(true);
    const id = userName.trim();
    const baseUrl = url.trim() || DEFAULT_BASE_URL;
    addConnection({ id, exchange: brokerId, userName: id, label: label.trim() || undefined, baseUrl, status: 'connecting' });
    try {
      await authService.connect(id, apiKey.trim(), url.trim() || undefined);
      updateConnection(id, { status: 'connected' });
      if (rememberCredentials) {
        const profile: CredentialProfile = { id, exchange: brokerId, userName: id, apiKey: apiKey.trim(), baseUrl, label: label.trim() || undefined };
        await credentialService.save(profile);
      }
      setAccounts(await accountService.searchAccounts());
      onClose();
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Connection failed';
      updateConnection(id, { status: 'error', errorMessage: message });
      setError(message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="border border-(--color-border) rounded-lg" style={{ padding: '20px' }}>
      <div className="text-xs font-medium text-(--color-text) uppercase tracking-wider" style={{ marginBottom: 14 }}>New Connection</div>

      <div className="flex items-center flex-wrap" style={{ gap: 8, marginBottom: 16 }}>
        {MAIN_BROKERS.map((b) => (
          <Button
            key={b.id}
            variant="tab"
            active={b.id === brokerId}
            onClick={b.id === brokerId ? undefined : () => { setBrokerId(b.id); setKeys({}); setError(null); }}
            disabled={busy}
          >
            <span className="flex items-center" style={{ gap: 8 }}>
              <SymbolLogo src={b.logo} label={b.label} size={18} round={false} />
              {b.label}
            </span>
          </Button>
        ))}
      </div>

      {keyed ? (
        <>
          <div className="flex items-center" style={{ gap: 8, marginBottom: 12 }}>
            <span className="text-xs text-(--color-text-medium)" style={{ marginRight: 4 }}>Network</span>
            {NETWORKS.map((n) => (
              <Button
                key={String(n.isTestnet)}
                variant="tab"
                active={n.isTestnet === isTestnet}
                onClick={n.isTestnet === isTestnet ? undefined : () => { setIsTestnet(n.isTestnet); setError(null); }}
                disabled={busy}
              >
                {n.isTestnet ? broker.testnetName ?? 'Test' : 'Live'}
              </Button>
            ))}
          </div>
          <div style={{ marginBottom: 12 }}>
            <Field label="Label" hint="optional" type="text" value={label} onChange={(e) => setLabel(e.target.value)} disabled={busy} placeholder="Main, Scalping…" />
          </div>
          {wallet ? (
            <div style={{ marginBottom: 12 }}>
              <Field label="API wallet private key" type="password" name="wallet-key" autoComplete="off" value={walletKey} onChange={(e) => setWalletKey(e.target.value)} disabled={busy} placeholder="0x…" />
            </div>
          ) : fields.map((f) => (
            <div key={f.key} style={{ marginBottom: 12 }}>
              <Field label={f.label} type="password" name={`${broker.id}-${f.key}`} autoComplete="new-password" value={keys[f.key] ?? ''} onChange={(e) => setKeys({ ...keys, [f.key]: e.target.value })} disabled={busy} />
            </div>
          ))}
          <p className="text-xs text-(--color-text-medium)" style={{ marginBottom: 12 }}>
            {wallet ? (
              <>
                Create an API wallet on {broker.label} (More → API) and paste its private key. It can trade but cannot withdraw.
                Don't use your main wallet's key.
              </>
            ) : broker.loginHelp}
          </p>
          <div style={{ marginBottom: 14 }}>
            <Checkbox checked={rememberCredentials} onChange={setRememberCredentials} label="Remember key (stored encrypted on the server)" className="text-xs" />
          </div>
        </>
      ) : oauth ? (
        <p className="text-sm text-(--color-text-medium)" style={{ marginBottom: 16 }}>
          You'll sign in on {broker.label}'s own page and approve access. Works with any {broker.label} broker, live or demo.
        </p>
      ) : (
        <>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginBottom: 12 }}>
            <Field label="Username" type="text" name="username" autoComplete="username" value={userName} onChange={(e) => setUserName(e.target.value)} disabled={busy} placeholder="your-projectx-username" />
            <Field label="API Key" type="password" name="password" autoComplete="current-password" value={apiKey} onChange={(e) => setApiKey(e.target.value)} disabled={busy} placeholder="••••••••••••••••" />
            <Field label="Label" hint="optional" type="text" value={label} onChange={(e) => setLabel(e.target.value)} disabled={busy} placeholder="50K Combine" />
            <Field label="Gateway URL" type="text" value={url} onChange={(e) => setUrl(e.target.value)} disabled={busy} placeholder={DEFAULT_BASE_URL} />
          </div>
          <div style={{ marginBottom: 14 }}>
            <Checkbox checked={rememberCredentials} onChange={setRememberCredentials} label="Remember credentials" className="text-xs" />
          </div>
        </>
      )}

      {!signedIn && (
        <p className="text-sm text-(--color-text)" style={{ marginBottom: 16 }}>
          Sign in to your terminal account first, so the connection is saved to it.
        </p>
      )}

      <div className="flex items-center justify-end" style={{ gap: 10 }}>
        <Button variant="secondary" onClick={onClose} disabled={busy}>Cancel</Button>
        {!signedIn ? (
          <Button variant="filled" onClick={() => openAuthModal()}>Sign in</Button>
        ) : keyed ? (
          <Button variant="filled" onClick={connectWithKeys} disabled={busy || !complete}>
            {busy ? 'Connecting…' : 'Connect'}
          </Button>
        ) : oauth ? (
          <Button variant="filled" onClick={loginOnBrokerSite} disabled={busy}>
            {busy ? 'Opening…' : `Log in with ${broker.label}`}
          </Button>
        ) : (
          <Button variant="filled" onClick={connectWithApiKey} disabled={busy || !userName || !apiKey}>
            {busy ? 'Connecting…' : 'Connect'}
          </Button>
        )}
      </div>

      {error && (
        <p className="text-xs text-(--color-error) bg-(--color-error)/10 rounded-lg" style={{ padding: '10px 16px', marginTop: 12 }}>{error}</p>
      )}
    </div>
  );
}
