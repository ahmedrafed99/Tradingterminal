import { useStore } from '../store/useStore';
import { IS_DEMO } from '../adapters/demo/index';

/**
 * Whether the server-wide tools (candle database, Strategy Lab, live strategies) are
 * available: the signed-in user is an app admin (ADMIN_EMAILS on the server). The
 * server enforces this too — hiding is only so others don't see tools they can't use.
 */
export function useIsAdmin(): boolean {
  const isAdmin = useStore((s) => s.user?.isAdmin === true);
  return IS_DEMO || isAdmin;
}
