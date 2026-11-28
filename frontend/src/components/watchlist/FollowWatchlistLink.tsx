import { useEffect, useRef, useState } from 'react';
import { useStore } from '../../store/useStore';
import { followFromLink } from '../../analyses/watchlistShareSync';

const PARAM = 'watchlist';
/** Holds the token while a guest signs in (survives the refresh a Google sign-in does). */
const PENDING_KEY = 'pending-shared-watchlist';

function readPending(): string | null {
  try { return sessionStorage.getItem(PENDING_KEY); } catch { return null; }
}
function writePending(token: string | null) {
  try {
    if (token) sessionStorage.setItem(PENDING_KEY, token);
    else sessionStorage.removeItem(PENDING_KEY);
  } catch { /* storage blocked: the link just needs reopening after sign-in */ }
}

/**
 * Opening a watchlist share link (?watchlist=<token>) follows that list and shows it.
 * A guest is asked to sign in first. Renders nothing.
 */
export function FollowWatchlistLink() {
  const identityLoaded = useStore((s) => s.identityLoaded);
  const hydrated = useStore((s) => s.settingsHydrated);
  const signedIn = useStore((s) => s.user !== null);
  const addToast = useStore((s) => s.addToast);
  const openAuthModal = useStore((s) => s.openAuthModal);
  const [token] = useState<string | null>(() => {
    // Move the token out of the address bar so a refresh doesn't follow again
    const url = new URL(window.location.href);
    const fromUrl = url.searchParams.get(PARAM);
    if (fromUrl) {
      url.searchParams.delete(PARAM);
      window.history.replaceState(window.history.state, '', url.toString());
      writePending(fromUrl);
    }
    return fromUrl ?? readPending();
  });
  const handled = useRef(false);

  useEffect(() => {
    if (!token || !identityLoaded || signedIn) return;
    addToast({ kind: 'info', title: 'Sign in to follow this shared watchlist', duration: 6000 });
    openAuthModal();
  }, [token, identityLoaded, signedIn, addToast, openAuthModal]);

  useEffect(() => {
    if (!token || !signedIn || !hydrated || handled.current) return;
    handled.current = true;
    writePending(null);
    void followFromLink(token);
  }, [token, signedIn, hydrated]);

  return null;
}
