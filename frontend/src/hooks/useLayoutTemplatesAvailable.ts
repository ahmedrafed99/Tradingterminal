import { useStore } from '../store/useStore';
import { IS_DEMO } from '../adapters/demo/index';

/** Saved layouts are for signed-in accounts only (and never in the demo build). */
export function layoutTemplatesAvailable(s: { user: unknown }): boolean {
  return s.user != null && !IS_DEMO;
}

export function useLayoutTemplatesAvailable(): boolean {
  return useStore(layoutTemplatesAvailable);
}
