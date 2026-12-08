import type { ExchangePositions } from '../types';
import type { OkxClient } from './client';
import type { OkxIds } from './ids';
import { toCoins, type OkxInstrument, type OkxInstruments } from './instruments';

export interface OkxPosition {
  instId: string;
  /** Contracts. Signed in one-way mode; positive in long/short mode, where posSide says which. */
  pos: string;
  posSide: 'net' | 'long' | 'short';
  mgnMode: 'cross' | 'isolated';
  avgPx: string;
  upl: string;
  liqPx: string;
}

export function mapPosition(p: OkxPosition, accountId: string, ids: OkxIds, instrument: OkxInstrument) {
  const contracts = Number(p.pos);
  const short = p.posSide === 'short' || (p.posSide === 'net' && contracts < 0);
  return {
    id: ids.contract(p.instId),
    accountId,
    contractId: ids.contract(p.instId),
    type: short ? 2 : 1, // app's PositionType: 1 = long, 2 = short
    size: toCoins(instrument, Math.abs(contracts)),
    averagePrice: Number(p.avgPx),
    unrealizedPnl: Number(p.upl),
    liquidationPrice: Number(p.liqPx) > 0 ? Number(p.liqPx) : null,
  };
}

export type AppPosition = ReturnType<typeof mapPosition>;

/** Whether a position is worth reporting again. Open P&L is left out: it moves with every price. */
export function positionChanged(before: AppPosition, after: AppPosition): boolean {
  return before.size !== after.size || before.type !== after.type
    || before.averagePrice !== after.averagePrice || before.liquidationPrice !== after.liquidationPrice;
}

async function rawPositions(client: OkxClient): Promise<OkxPosition[]> {
  const all = await client.get<OkxPosition[]>('/api/v5/account/positions', { instType: 'SWAP' });
  return all.filter((p) => Number(p.pos) !== 0);
}

export async function openPositions(client: OkxClient, ids: OkxIds, instruments: OkxInstruments): Promise<AppPosition[]> {
  const [raw, list] = await Promise.all([rawPositions(client), instruments.all()]);
  return raw.flatMap((p) => (list.has(p.instId) ? [mapPosition(p, client.accountId(), ids, list.get(p.instId)!)] : []));
}

export function createPositions(client: OkxClient, ids: OkxIds, instruments: OkxInstruments): ExchangePositions {
  return {
    async searchOpen() {
      return { success: true, positions: await openPositions(client, ids, instruments) };
    },

    async closeContract({ contractId }) {
      const instId = ids.instId(contractId);
      const open = (await rawPositions(client)).filter((p) => p.instId === instId);
      if (open.length === 0) return { success: false, errorMessage: 'No open position to close' };
      for (const p of open) {
        await client.post('/api/v5/trade/close-position', {
          instId,
          mgnMode: p.mgnMode,
          autoCxl: true, // closing orders still resting would block the close
          ...(p.posSide === 'net' ? {} : { posSide: p.posSide }),
        });
      }
      return { success: true };
    },
  };
}
