/**
 * What Symbol search offers: instrument types first, then the exchanges of the picked type.
 * A broker is never a type of its own: it is one of the exchanges under its type.
 */
import { MAIN_BROKERS, networksOf, type BrokerInfo } from '../constants/brokers';
import { exchangeLogoUrl } from '../constants/viewOnly';
import type { ViewOnlyExchange } from '../services/marketDataService';

export const WATCHLIST_TYPE = 'watchlist';
export const ALL_EXCHANGES = '';

export type PublicMarket = 'perpetual' | 'spot';

export interface InstrumentType {
  id: string;
  label: string;
  /** Set when public exchange listings exist for this type (viewable without a login). */
  market: PublicMarket | null;
  disabled: boolean;
}

export interface ExchangeChip {
  id: string;
  label: string;
  logo: string | null;
  /** Live and testnet / demo, when the testnet can be picked. */
  variants?: { id: string; label: string }[];
}

const PUBLIC_TYPES: InstrumentType[] = [
  { id: 'perpetuals', label: 'Perpetuals', market: 'perpetual', disabled: false },
  { id: 'spot',       label: 'Spot',       market: 'spot',      disabled: false },
];

/** Types only a broker offers (Futures, CFD), named by the brokers themselves. */
const BROKER_TYPES: InstrumentType[] = MAIN_BROKERS
  .map((b) => b.category)
  .filter((c, i, all) => all.findIndex((x) => x.id === c.id) === i)
  .filter((c) => !PUBLIC_TYPES.some((t) => t.id === c.id))
  .map((c) => ({ ...c, market: null, disabled: false }));

export const INSTRUMENT_TYPES: InstrumentType[] = [
  { id: WATCHLIST_TYPE, label: 'Watchlist', market: null, disabled: false },
  ...BROKER_TYPES,
  ...PUBLIC_TYPES,
  { id: 'stocks', label: 'Stocks', market: null, disabled: true },
];

const mainBrokersOf = (type: InstrumentType) => MAIN_BROKERS.filter((b) => b.category.id === type.id);

const brokerChip = (b: BrokerInfo): ExchangeChip => ({ id: b.id, label: b.label, logo: b.logo });

/** A broker's chip, offering its testnet as a second version when that one is available. */
function withTestnets(chip: ExchangeChip, broker: BrokerInfo, available: (b: BrokerInfo) => boolean): ExchangeChip {
  const testnets = networksOf(broker).slice(1).filter(available);
  if (testnets.length === 0) return chip;
  return {
    ...chip,
    variants: [
      { id: chip.id, label: 'Live' },
      ...testnets.map((t) => ({ id: t.id, label: t.testnetName ?? 'Testnet' })),
    ],
  };
}

/** The exchanges shown under a type; `available` says which testnets are offered. */
export function exchangeChips(
  type: InstrumentType,
  publicExchanges: ViewOnlyExchange[],
  available: (testnet: BrokerInfo) => boolean,
): ExchangeChip[] {
  const brokers = mainBrokersOf(type);
  const { market } = type;
  if (!market) return brokers.map((b) => withTestnets(brokerChip(b), b, available));

  const chips: ExchangeChip[] = publicExchanges
    .filter((x) => x.markets.includes(market))
    .map((x) => ({ id: x.id, label: x.label, logo: exchangeLogoUrl(x.id) }));

  for (const broker of brokers) {
    let at = chips.findIndex((c) => c.id === broker.id);
    if (at < 0) at = chips.push(brokerChip(broker)) - 1;
    chips[at] = withTestnets(chips[at], broker, available);
  }
  return [{ id: ALL_EXCHANGES, label: 'All', logo: null }, ...chips];
}

/**
 * The broker whose own symbols to list for the picked exchange, or undefined for public listings.
 * An exchange that is both public and a broker lists the tradable symbols once the user is logged in.
 */
export function listedBroker(
  type: InstrumentType,
  exchangeId: string,
  isConnected: (b: BrokerInfo) => boolean,
): BrokerInfo | undefined {
  const networks = mainBrokersOf(type).flatMap(networksOf);
  const picked = networks.find((b) => b.id === exchangeId);
  if (!type.market) return picked ?? networks.find(isConnected) ?? networks[0];
  return picked && (picked.testnetOf || isConnected(picked)) ? picked : undefined;
}
