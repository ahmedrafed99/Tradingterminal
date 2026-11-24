import { useEffect, useRef } from 'react';

const GIS_SRC = 'https://accounts.google.com/gsi/client';

interface GoogleIdApi {
  initialize: (config: { client_id: string; callback: (res: { credential: string }) => void }) => void;
  renderButton: (el: HTMLElement, options: Record<string, string | number>) => void;
}
declare global {
  interface Window {
    google?: { accounts: { id: GoogleIdApi } };
  }
}

let scriptPromise: Promise<void> | null = null;

function loadGoogleScript(): Promise<void> {
  if (window.google?.accounts?.id) return Promise.resolve();
  scriptPromise ??= new Promise<void>((resolve, reject) => {
    const s = document.createElement('script');
    s.src = GIS_SRC;
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => { scriptPromise = null; reject(new Error('Could not load Google sign-in')); };
    document.head.appendChild(s);
  });
  return scriptPromise;
}

interface Props {
  clientId: string;
  onCredential: (credential: string) => void;
  /** Called if Google's script can't load (offline, blocked). */
  onError?: (message: string) => void;
  /** Button label: "Sign in with Google" vs "Sign up with Google". */
  text?: 'signin_with' | 'signup_with';
}

/** Google's own button (required by their branding rules) — the credential it returns is verified by our backend. */
export function GoogleSignInButton({ clientId, onCredential, onError, text = 'signin_with' }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  // Keep the latest callbacks without re-initialising Google's button on every render.
  const cbRef = useRef({ onCredential, onError });
  cbRef.current = { onCredential, onError };

  useEffect(() => {
    let cancelled = false;
    loadGoogleScript()
      .then(() => {
        if (cancelled || !ref.current || !window.google) return;
        window.google.accounts.id.initialize({
          client_id: clientId,
          callback: (res) => cbRef.current.onCredential(res.credential),
        });
        window.google.accounts.id.renderButton(ref.current, {
          type: 'standard', theme: 'filled_black', size: 'large', text, shape: 'rectangular', width: 320,
        });
      })
      .catch((err: Error) => cbRef.current.onError?.(err.message));
    return () => { cancelled = true; };
  }, [clientId, text]);

  return <div ref={ref} className="flex justify-center" style={{ minHeight: 40 }} />;
}
