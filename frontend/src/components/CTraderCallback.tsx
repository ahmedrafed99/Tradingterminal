import { useEffect, useRef, useState } from 'react';
import { authService } from '../services/authService';
import { CTRADER_ID, getBroker } from '../constants/brokers';
import { SymbolLogo } from './shared/SymbolLogo';

/** Landing page cTrader redirects to after the user approves access. Finishes the login, then goes home. */
export function CTraderCallback() {
  const [error, setError] = useState<string | null>(null);
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const params = new URLSearchParams(window.location.search);
    const code = params.get('code');
    if (!code) {
      setError(params.get('error_description') ?? params.get('error') ?? 'cTrader did not return a login code.');
      return;
    }
    authService.connectCTrader(code)
      .then(() => window.location.replace('/'))
      .catch(() => setError('Could not connect to cTrader. Please try again.'));
  }, []);

  return (
    <div className="h-screen flex items-center justify-center bg-(--color-bg) text-(--color-text) text-sm">
      {error ? (
        <div className="text-center">
          <div style={{ marginBottom: 12 }}>{error}</div>
          <a href="/" className="text-(--color-text-bright) underline">Back to the app</a>
        </div>
      ) : (
        <div className="flex items-center" style={{ gap: 10 }}>
          <SymbolLogo src={getBroker(CTRADER_ID)!.logo} label="cTrader" size={24} round={false} />
          Connecting to cTrader…
        </div>
      )}
    </div>
  );
}
