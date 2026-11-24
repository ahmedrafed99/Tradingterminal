import { useEffect } from 'react';
import { useStore } from '../store/useStore';
import { identityService } from '../services/identityService';
import { showToast, errorMessage } from '../utils/toast';

/** Removes a one-time token from the address bar so a refresh doesn't replay it. */
function stripQueryParam(name: string): void {
  const url = new URL(window.location.href);
  url.searchParams.delete(name);
  window.history.replaceState(null, '', url.pathname + url.search + url.hash);
}

/**
 * Restores the signed-in user on load (from the session cookie), loads sign-in config,
 * and handles links from emails: `?verify=<token>` and `?reset=<token>`.
 */
export function useIdentitySession(): void {
  useEffect(() => {
    const store = useStore.getState();
    let cancelled = false;

    identityService.getConfig()
      .then((c) => { if (!cancelled) store.setGoogleClientId(c.googleClientId); })
      .catch(() => { /* sign-in still works with email + password */ });

    identityService.me()
      .then((user) => { if (!cancelled) store.setUser(user); })
      .catch(() => { /* backend unreachable — stay signed out */ })
      .finally(() => { if (!cancelled) store.setIdentityLoaded(true); });

    const params = new URLSearchParams(window.location.search);
    const verifyToken = params.get('verify');
    const resetToken = params.get('reset');

    if (verifyToken) {
      stripQueryParam('verify');
      identityService.verifyEmail(verifyToken)
        .then(async (verified) => {
          showToast('success', 'Email confirmed');
          // Only reflect it if the browser is signed in as that same account.
          const current = await identityService.me().catch(() => null);
          if (!cancelled && current?.id === verified.id) useStore.getState().setUser(current);
        })
        .catch((err) => showToast('error', 'Could not confirm your email', errorMessage(err)));
    }

    if (resetToken) {
      stripQueryParam('reset');
      store.openAuthModal({ view: 'reset', resetToken });
    }

    return () => { cancelled = true; };
  }, []);
}
