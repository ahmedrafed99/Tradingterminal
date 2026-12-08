import type { ExchangeTrades } from '../types';
import { OrderSide } from '../../types/enums';
import type { OkxClient } from './client';
import { orderId, type OkxIds } from './ids';
import { toCoins, type OkxInstrument, type OkxInstruments } from './instruments';

export interface OkxFill {
  instId: string;
  tradeId: string;
  ordId: string;
  billId?: string;
  side: 'buy' | 'sell';
  fillPx: string;
  fillSz: string;
  fillPnl: string;
  /** Negative when charged. `fillFee` on the live feed. */
  fee?: string;
  fillFee?: string;
  ts: string;
  fillTime?: string;
  subType?: string;
}

/** OKX's fill kinds for opening a long or a short. */
const OPENING_KINDS = ['3', '4'];
const CLOSING_KINDS = ['5', '6'];
const PAGE = 100;
const MAX_PAGES = 20;

export function mapFill(f: OkxFill, accountId: string, ids: OkxIds, instrument: OkxInstrument) {
  const pnl = Number(f.fillPnl || 0);
  const opening = OPENING_KINDS.includes(f.subType ?? '') || (!CLOSING_KINDS.includes(f.subType ?? '') && !pnl);
  return {
    id: `${f.instId}:${f.tradeId}`,
    accountId,
    contractId: ids.contract(f.instId),
    price: Number(f.fillPx),
    size: toCoins(instrument, Number(f.fillSz)),
    side: f.side === 'buy' ? OrderSide.Buy : OrderSide.Sell,
    fees: -Number(f.fillFee ?? f.fee ?? 0),
    commissions: 0,
    voided: false,
    orderId: orderId({ kind: 'order', instId: f.instId, ordId: f.ordId }),
    creationTimestamp: new Date(Number(f.fillTime || f.ts)).toISOString(),
    // The app tells entries from exits by this being empty
    profitAndLoss: opening ? null : pnl,
  };
}

export function createTrades(client: OkxClient, ids: OkxIds, instruments: OkxInstruments): ExchangeTrades {
  return {
    /** OKX keeps three months of fills. */
    async search({ startTimestamp, endTimestamp }) {
      const fills: OkxFill[] = [];
      let after: string | undefined;
      for (let page = 0; page < MAX_PAGES; page++) {
        const batch = await client.get<OkxFill[]>('/api/v5/trade/fills-history', {
          instType: 'SWAP',
          begin: String(Math.max(0, new Date(startTimestamp).getTime() || 0)),
          end: endTimestamp ? String(new Date(endTimestamp).getTime()) : undefined,
          limit: String(PAGE),
          after,
        });
        fills.push(...batch);
        if (batch.length < PAGE) break;
        after = batch[batch.length - 1].billId;
      }
      const list = await instruments.all();
      const trades = fills
        .filter((f) => list.has(f.instId))
        .map((f) => mapFill(f, client.accountId(), ids, list.get(f.instId)!))
        .sort((a, b) => a.creationTimestamp.localeCompare(b.creationTimestamp));
      return { success: true, trades };
    },
  };
}
