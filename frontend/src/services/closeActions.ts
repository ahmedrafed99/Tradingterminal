/**
 * Closing positions at the user's request. Every close button goes through here.
 * Automatic closes (risk guard) call positionService directly: they must not be
 * marked as manual.
 */
import { positionService } from './positionService';
import { markAsManualClose } from './manualCloseTracker';
import { showToast, errorMessage } from '../utils/toast';

export interface CloseTarget {
  accountId: string;
  contractId: string;
}

/** Close one position. A failure is shown to the user, never thrown. */
export async function closePositionByUser({ accountId, contractId }: CloseTarget): Promise<void> {
  try {
    markAsManualClose(contractId); // before the request: the fill can arrive first
    await positionService.closePosition(accountId, contractId);
  } catch (err) {
    showToast('error', 'Failed to close position', errorMessage(err));
  }
}

/** Close several positions and report how many went through. */
export async function flattenByUser(targets: CloseTarget[]): Promise<void> {
  if (targets.length === 0) return;
  for (const t of targets) markAsManualClose(t.contractId);
  const { ok, failed } = await positionService.closeMany(
    targets.map(({ accountId, contractId }) => ({ accountId, contractId })),
  );
  if (failed > 0) showToast('error', `Closed ${ok} · ${failed} failed`, '');
  else showToast('info', `Flattened ${ok} position${ok === 1 ? '' : 's'}`, '');
}
