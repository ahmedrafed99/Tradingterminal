/**
 * Marks a reported connection as down, and clears it when its stream comes back. It only changes
 * the status: the screens using that broker say so themselves.
 */
import { useStore } from '../store/useStore';
import { brokerIdOf } from '../constants/brokers';
import { onConnectionDown, type DownReport } from '../utils/connectionDownReports';
import { reconnect } from './reconnect';
import { accountService } from './accountService';

function affected({ connectionId, accountId, exchange }: DownReport, status: 'connected' | 'error') {
  const { connections, accounts } = useStore.getState();
  const live = connections.filter((c) => c.status === status);
  const own = connectionId ?? accounts.find((a) => a.id === accountId)?.connectionId;
  if (own) return live.filter((c) => c.id === own);
  return exchange ? live.filter((c) => brokerIdOf(c) === exchange) : [];
}

export function markConnectionDown(report: DownReport): void {
  const { connections, updateConnection } = useStore.getState();
  // The server holds nothing (it restarted): sign every connection in again
  if (report.notHeld) {
    for (const conn of connections.filter((c) => c.status === 'connected')) reconnect(conn);
    return;
  }
  for (const conn of affected(report, 'connected')) updateConnection(conn.id, { status: 'error', errorMessage: report.reason });
}

function markConnectionUp(report: DownReport): void {
  const { accounts, updateConnection, setAccounts } = useStore.getState();
  for (const conn of affected(report, 'error')) {
    updateConnection(conn.id, { status: 'connected', errorMessage: undefined });
    // Its accounts are missing if the page was loaded while it was down
    if (!accounts.some((a) => a.connectionId === conn.id)) accountService.searchAccounts().then(setAccounts).catch(() => {});
  }
}

export function watchConnections(): () => void {
  return onConnectionDown((report) => (report.up ? markConnectionUp(report) : markConnectionDown(report)));
}
