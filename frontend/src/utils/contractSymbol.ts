import type { Contract } from '../services/marketDataService';
import { isCTraderId } from './ctrader';
import { coinOfHyperliquidId, isHyperliquidId } from './hyperliquid';
import { isOkxId, symbolOfOkxId } from './okx';
import { shortSymbol } from './formatters';

/** Display symbol for a contract id. cTrader ids are only numbers, so they need the contract (a dash until loaded). */
export function contractSymbol(contract: Contract | null, contractId: string): string {
  if (isHyperliquidId(contractId)) return coinOfHyperliquidId(contractId);
  if (isOkxId(contractId)) return symbolOfOkxId(contractId);
  if (!isCTraderId(contractId)) return shortSymbol(contractId);
  return contract?.name ?? '—';
}
