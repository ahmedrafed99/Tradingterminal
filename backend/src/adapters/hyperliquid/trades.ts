import type { ExchangeTrades } from '../types';
import { OrderSide } from '../../types/enums';
import type { HlClient } from './client';
import { isPerpCoin, type HlIds } from './ids';

export interface HlFill {
  coin: string;
  px: string;
  sz: string;
  side: 'B' | 'A';
  time: number;
  dir: string;        // e.g. "Open Long", "Close Short", "Long > Short"
  closedPnl: string;
  oid: number;
  fee: string;
  tid: number;
}

export function mapFill(f: HlFill, accountId: string, ids: HlIds) {
  const closedPnl = parseFloat(f.closedPnl);
  const opening = f.dir?.startsWith('Open') && !closedPnl;
  return {
    id: String(f.tid),
    accountId,
    contractId: ids.contract(f.coin),
    price: parseFloat(f.px),
    size: parseFloat(f.sz),
    side: f.side === 'B' ? OrderSide.Buy : OrderSide.Sell,
    fees: parseFloat(f.fee),
    commissions: 0,
    voided: false,
    orderId: ids.appId(f.coin, f.oid),
    creationTimestamp: new Date(f.time).toISOString(),
    // The app tells entries from exits by this being empty
    profitAndLoss: opening ? null : closedPnl,
  };
}

export function createTrades(client: HlClient, ids: HlIds): ExchangeTrades {
  return {
    async search({ startTimestamp, endTimestamp }) {
      const wallet = client.getWalletAddress();
      const fills = await client.info<HlFill[]>({
        type: 'userFillsByTime',
        user: wallet,
        startTime: Math.max(0, new Date(startTimestamp).getTime() || 0),
        ...(endTimestamp ? { endTime: new Date(endTimestamp).getTime() } : {}),
      });
      const trades = fills
        .filter((f) => isPerpCoin(f.coin))
        .sort((a, b) => a.time - b.time)
        .map((f) => mapFill(f, client.getAccountId(), ids));
      return { success: true, trades };
    },
  };
}
