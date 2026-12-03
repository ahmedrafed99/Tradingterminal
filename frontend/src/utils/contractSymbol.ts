import type { Contract } from '../services/marketDataService';
import { isCTraderId } from './ctrader';
import { shortSymbol } from './formatters';

/** Display symbol for a contract id. cTrader ids are only numbers, so they need the contract (a dash until loaded). */
export function contractSymbol(contract: Contract | null, contractId: string): string {
  if (!isCTraderId(contractId)) return shortSymbol(contractId);
  return contract?.name ?? '—';
}
