import { useEffect } from 'react';
import { useStore } from '../store/useStore';
import { IS_DEMO } from '../adapters/demo/index';
import { startSharedSync } from '../analyses/sharedSync';

/**
 * Keeps shared analyses live for the signed-in user (docs/shared/analyses/).
 * Starts after the account's settings loaded, so that load can't overwrite shared drawings.
 */
export function useSharedAnalysesSync(): void {
  const userId = useStore((s) => s.user?.id ?? null);
  const hydrated = useStore((s) => s.settingsHydrated);

  useEffect(() => {
    if (IS_DEMO || userId === null || !hydrated) return;
    return startSharedSync();
  }, [userId, hydrated]);

  // Signed out: forget shared analyses
  useEffect(() => {
    if (userId === null) useStore.setState({ sharedAnalyses: [], sharedFolders: [], followedWatchlists: [], watchlistShares: [] });
  }, [userId]);
}
