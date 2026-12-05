import type { ExchangePositions } from '../types';
import { OrderSide } from '../../types/enums';
import type { HlClient } from './client';
import { placeReduceOnlyMarket } from './orders';
import { isPerpCoin, type HlIds } from './ids';

export interface HlClearinghouseState {
  marginSummary: { accountValue: string };
  assetPositions: {
    position: {
      coin: string;
      szi: string;      // positive = long, negative = short
      entryPx: string | null;
      unrealizedPnl: string;
      liquidationPx: string | null;
    };
  }[];
}

export function mapPositions(data: HlClearinghouseState, accountId: string, ids: HlIds) {
  return data.assetPositions
    .map((ap) => ap.position)
    .filter((p) => isPerpCoin(p.coin) && parseFloat(p.szi) !== 0)
    .map((p) => {
      const szi = parseFloat(p.szi);
      return {
        id: ids.contract(p.coin),
        accountId,
        contractId: ids.contract(p.coin),
        type: szi > 0 ? 1 : 2,   // app's PositionType: 1 = long, 2 = short
        size: Math.abs(szi),
        averagePrice: p.entryPx != null ? parseFloat(p.entryPx) : 0,
        unrealizedPnl: parseFloat(p.unrealizedPnl),
        liquidationPrice: p.liquidationPx != null ? parseFloat(p.liquidationPx) : null,
      };
    });
}

export type AppPosition = ReturnType<typeof mapPositions>[number];

/** Whether a position is worth reporting again. Open P&L is left out: it moves with every price. */
export function positionChanged(before: AppPosition, after: AppPosition): boolean {
  return before.size !== after.size || before.type !== after.type
    || before.averagePrice !== after.averagePrice || before.liquidationPrice !== after.liquidationPrice;
}

export async function openPositions(client: HlClient, ids: HlIds): Promise<AppPosition[]> {
  const wallet = client.getWalletAddress();
  return mapPositions(await client.info<HlClearinghouseState>({ type: 'clearinghouseState', user: wallet }), client.getAccountId(), ids);
}

export function createPositions(client: HlClient, ids: HlIds): ExchangePositions {
  return {
    async searchOpen() {
      return { success: true, positions: await openPositions(client, ids) };
    },

    async closeContract({ contractId }) {
      const position = (await openPositions(client, ids)).find((p) => p.contractId === contractId);
      if (!position) return { success: false, errorMessage: 'No open position to close' };
      await placeReduceOnlyMarket(client, ids, {
        contractId,
        side: position.type === 1 ? OrderSide.Sell : OrderSide.Buy,
        size: position.size,
      });
      return { success: true };
    },
  };
}
