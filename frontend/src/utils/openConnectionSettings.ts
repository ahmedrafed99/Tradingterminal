import { useStore } from '../store/useStore';

/** Open Settings on the broker connections tab. */
export function openConnectionSettings(): void {
  const { setSettingsInitialTab, setSettingsOpen } = useStore.getState();
  setSettingsInitialTab('datafeed');
  setSettingsOpen(true);
}
