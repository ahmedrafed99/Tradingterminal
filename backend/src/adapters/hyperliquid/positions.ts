import type { ExchangePositions } from '../types';
import { OrderSide } from '../../types/enums';
import type { HlClient } from './client';
import { placeReduceOnlyMarket } from './orders';

interface HlAssetPosition {
  position: {
    coin: string;
    szi: string;      // positive = long, negative = short
    entryPx: string | null;
    positionValue: string;
    unrealizedPnl: string;
    liquidationPx: string | null;
    marginUsed: string;
  };
  type: string;
}

interface HlClearinghouseState {
  assetPositions: HlAssetPosition[];
}

export function createPositions(client: HlClient): ExchangePositions {
  const positions: ExchangePositions = {
    async searchOpen(_accountId) {
      const wallet = client.getWalletAddress();
      const data = await client.info<HlClearinghouseState>({
        type: 'clearinghouseState',
        user: wallet,
      });

      const positions = data.assetPositions
        .filter((ap) => parseFloat(ap.position.szi) !== 0)
        .map((ap) => {
          const szi = parseFloat(ap.position.szi);
          return {
            id: ap.position.coin,
            accountId: wallet,
            contractId: ap.position.coin,
            type: szi > 0 ? 1 : 2,   // app's PositionType: 1 = long, 2 = short
            size: Math.abs(szi),
            averagePrice: ap.position.entryPx != null ? parseFloat(ap.position.entryPx) : 0,
            unrealizedPnl: parseFloat(ap.position.unrealizedPnl),
            liquidationPrice: ap.position.liquidationPx != null
              ? parseFloat(ap.position.liquidationPx)
              : null,
          };
        });
      return { success: true, positions };
    },

    async closeContract({ accountId, contractId }) {
      const open = (await positions.searchOpen(accountId)) as {
        positions: { contractId: string; type: number; size: number }[];
      };
      const position = open.positions.find((x) => x.contractId === contractId);
      if (!position) throw new Error(`[HL] No open position on ${contractId}`);
      await placeReduceOnlyMarket(client, {
        contractId,
        side: position.type === 1 ? OrderSide.Sell : OrderSide.Buy,
        size: position.size,
      });
      return { success: true };
    },
  };
  return positions;
}
