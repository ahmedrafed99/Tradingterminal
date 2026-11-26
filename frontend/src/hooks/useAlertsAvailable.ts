import { useStore } from '../store/useStore';
import { IS_DEMO } from '../adapters/demo/index';

/** Price alerts are for signed-in accounts only (and never in the demo build). */
export function useAlertsAvailable(): boolean {
  const signedIn = useStore((s) => s.user != null);
  return signedIn && !IS_DEMO;
}
