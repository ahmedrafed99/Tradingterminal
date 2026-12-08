/**
 * Close buttons share one action: the close is marked as manual before the
 * request goes out, and failures are reported.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { closePositionByUser, flattenByUser } from '../services/closeActions';
import { positionService } from '../services/positionService';
import { consumeManualClose } from '../services/manualCloseTracker';
import { showToast } from '../utils/toast';

vi.mock('../utils/toast', () => ({ showToast: vi.fn(), errorMessage: (e: Error) => e.message }));
vi.mock('../services/api', () => ({ default: { get: vi.fn(), post: vi.fn() } }));

describe('close actions', () => {
  beforeEach(() => { vi.restoreAllMocks(); vi.mocked(showToast).mockClear(); });

  it('marks the close as manual before sending it', async () => {
    let markedAtSend = false;
    const close = vi.spyOn(positionService, 'closePosition').mockImplementation(async (_a, contractId) => {
      markedAtSend = consumeManualClose(contractId);
    });

    await closePositionByUser({ accountId: 'A', contractId: 'MNQ' });

    expect(close).toHaveBeenCalledWith('A', 'MNQ');
    expect(markedAtSend).toBe(true);
    expect(showToast).not.toHaveBeenCalled();
  });

  it('shows the reason when a close is refused', async () => {
    vi.spyOn(positionService, 'closePosition').mockRejectedValue(new Error('market closed'));

    await closePositionByUser({ accountId: 'A', contractId: 'MNQ' });

    expect(showToast).toHaveBeenCalledWith('error', 'Failed to close position', 'market closed');
  });

  it('flattens every position and counts the failures', async () => {
    const close = vi.spyOn(positionService, 'closePosition').mockImplementation(async (_a, contractId) => {
      if (contractId === 'MES') throw new Error('refused');
    });

    await flattenByUser([{ accountId: 'A', contractId: 'MNQ' }, { accountId: 'B', contractId: 'MES' }]);

    expect(close).toHaveBeenCalledTimes(2);
    expect(consumeManualClose('MNQ')).toBe(true);
    expect(consumeManualClose('MES')).toBe(true);
    expect(showToast).toHaveBeenCalledWith('error', 'Closed 1 · 1 failed', '');
  });
});
