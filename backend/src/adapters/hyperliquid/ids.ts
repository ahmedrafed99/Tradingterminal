/**
 * Id formats the app sees. Contracts are `HL.<coin>` (live) or `HL.TEST.<coin>` (testnet):
 * they can't be mistaken for another broker's, and the two networks' price histories never
 * share a cache. Orders are `<coin>:<oid>`.
 *
 * Hyperliquid gives a modified order a new oid. The app expects an order to keep its id,
 * so the connection remembers which original id each new oid stands for.
 */
const CONTRACT_PREFIX = 'HL.';
const TESTNET_PREFIX = 'HL.TEST.';

export const isHlContractId = (id: string) => id.startsWith(CONTRACT_PREFIX);
export const coinOf = (contractId: string) => {
  for (const prefix of [TESTNET_PREFIX, CONTRACT_PREFIX]) {
    if (contractId.startsWith(prefix)) return contractId.slice(prefix.length);
  }
  return contractId;
};

/** Plain perpetuals only: no spot pairs (`@107`, `PURR/USDC`) or builder-deployed markets (`xyz:NVDA`). */
export const isPerpCoin = (coin: string) => !/[@/:]/.test(coin);

/** The ids of one connection. */
export class HlIds {
  constructor(private state: { isTestnet: boolean }) {}

  contract(coin: string): string {
    return `${this.state.isTestnet ? TESTNET_PREFIX : CONTRACT_PREFIX}${coin}`;
  }

  /** True for this network's contract ids. */
  owns(contractId: string): boolean {
    return contractId === this.contract(coinOf(contractId));
  }

  /** The coin behind a contract id; refuses a symbol saved from the other network. */
  coin(contractId: string): string {
    const coin = coinOf(contractId);
    if (isHlContractId(contractId) && !this.owns(contractId)) {
      throw new Error(`${coin} on this chart is from Hyperliquid ${this.state.isTestnet ? 'live' : 'testnet'}. Connect it in Settings, or pick the symbol again from symbol search.`);
    }
    return coin;
  }

  private originalByCurrent = new Map<number, number>();
  private currentByOriginal = new Map<number, number>();
  private busy: Promise<unknown> = Promise.resolve();

  /** The app id of an order that is `oid` on the exchange. */
  appId(coin: string, oid: number): string {
    return `${coin}:${this.originalByCurrent.get(oid) ?? oid}`;
  }

  /** The exchange coin and oid behind an app id. */
  resolve(id: string): { coin: string; oid: number } {
    const sep = id.lastIndexOf(':');
    if (sep < 0) throw new Error(`[HL] Invalid order ID format: "${id}" — expected "COIN:OID"`);
    const coin = coinOf(id.slice(0, sep));
    const oid = parseInt(id.slice(sep + 1), 10);
    if (!coin || isNaN(oid)) throw new Error(`[HL] Cannot parse order ID: "${id}"`);
    return { coin, oid: this.currentByOriginal.get(oid) ?? oid };
  }

  replaced(oldOid: number, newOid: number): void {
    const original = this.originalByCurrent.get(oldOid) ?? oldOid;
    this.originalByCurrent.delete(oldOid);
    this.originalByCurrent.set(newOid, original);
    this.currentByOriginal.set(original, newOid);
  }

  /** Runs a modification; `settled()` waits for it, so order lists aren't read half-renamed. */
  modifying<T>(work: () => Promise<T>): Promise<T> {
    const run = work();
    this.busy = Promise.allSettled([this.busy, run]);
    return run;
  }

  async settled(): Promise<void> {
    await this.busy;
  }
}
