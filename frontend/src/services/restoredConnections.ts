/**
 * After a page load the server only says which logins it holds, not whether they still work,
 * so it is asked once. Nothing else asks: see utils/connectionDownReports.
 */
import { useStore } from '../store/useStore';
import { authService } from './authService';
import { markConnectionDown } from './connectionDown';

export async function checkRestoredConnections(): Promise<void> {
  const asked = useStore.getState().connections.filter((c) => c.status === 'connected');
  if (asked.length === 0) return;
  try {
    const health = await authService.health();
    for (const { id } of asked) {
      const answer = health[id];
      if (answer && !answer.ok) markConnectionDown({ connectionId: id, reason: answer.reason });
    }
  } catch {
    // The app's own server is unreachable, which says nothing about the brokers
  }
}
