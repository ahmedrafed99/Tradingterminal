/**
 * Places, moves, cancels and closes real orders on an OKX **demo** account through the app's own
 * adapter, and reports what passed. Uses the demo login saved in the app (connect OKX demo once
 * with "Remember key"); it never touches a live login and never prints a key.
 *
 * Run from the repo root:  backend/node_modules/.bin/tsx tools/okx-demo-check.ts
 *
 * Only a symbol with no open position or order is used, and everything it opened is closed again.
 */
import * as http from 'http';
import * as path from 'path';
import { createRequire } from 'module';
import { createOkxAdapter } from '../backend/src/adapters/okx';
import { OKX_DEMO } from '../backend/src/adapters/okx/networks';
import { readProfiles, usersWithLogins } from '../backend/src/services/credentialStore';
import { OrderSide, OrderType } from '../backend/src/types/enums';

const WebSocket = createRequire(path.resolve('backend/package.json'))('ws');

const CANDIDATES = ['SOL', 'ETH', 'XRP', 'DOGE', 'BTC'].map((c) => `OKX.DEMO.${c}-USDT-SWAP`);
const SETTLE_MS = 1_500;
const { Market, Limit, Stop } = OrderType;
const { Buy, Sell } = OrderSide;

interface Order { id: string; contractId: string; status: number; size: number; limitPrice?: number; stopPrice?: number }
interface Position { contractId: string; type: number; size: number }
interface Contract { id: string; tickSize: number; quantityStep: number; defaultQuantity: number; midPrice: number }

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));
const results: boolean[] = [];

async function step(name: string, work: () => Promise<void>): Promise<void> {
  try {
    await work();
    results.push(true);
    console.log(`PASS  ${name}`);
  } catch (err) {
    results.push(false);
    console.log(`FAIL  ${name}\n      ${err instanceof Error ? err.message : err}`);
  }
}

function expect(ok: boolean, what: string, seen?: unknown): void {
  if (!ok) throw new Error(`${what}${seen === undefined ? '' : ` (saw ${JSON.stringify(seen)})`}`);
}

async function main(): Promise<void> {
  process.loadEnvFile(path.resolve('backend/.env'));
  const saved = usersWithLogins().flatMap((u) => readProfiles(u)).find((p) => p.exchange === OKX_DEMO.id && p.secrets);
  if (!saved) throw new Error('No saved OKX demo login. Connect OKX demo in the app with "Remember key" ticked.');

  const adapter = createOkxAdapter(OKX_DEMO);
  await adapter.auth.connect({ exchange: OKX_DEMO.id, credentials: saved.secrets! });
  const { orders, positions, marketData, trades } = adapter;
  const accountId = adapter.ownAccountId!();
  const account = ((await adapter.accounts.list()) as { accounts: { balance: number; warnings: string[] }[] }).accounts[0];
  console.log(`Connected. Balance ${account.balance.toFixed(2)}`);
  if (account.warnings.length) throw new Error(account.warnings.join(' '));

  const allOrders = async () => ((await orders.searchOpen(accountId)) as { orders: Order[] }).orders;
  const allPositions = async () => ((await positions.searchOpen(accountId)) as { positions: Position[] }).positions;

  const busy = new Set([...await allOrders(), ...await allPositions()].map((x) => x.contractId));
  const contractId = CANDIDATES.find((id) => !busy.has(id));
  if (!contractId) throw new Error('Every candidate symbol has an open position or order.');
  const { contract } = (await marketData.searchContractById(contractId, false)) as { contract: Contract };
  const size = Number((contract.defaultQuantity * 2).toFixed(8));
  const price = contract.midPrice;
  const at = (factor: number) => Number((Math.round((price * factor) / contract.tickSize) * contract.tickSize).toFixed(10));
  const near = (a: number | undefined, b: number) => a !== undefined && Math.abs(a - b) < contract.tickSize * 1.5;
  console.log(`Using ${contractId}, size ${size}, price ${price}\n`);

  const mine = async () => { await sleep(SETTLE_MS); return (await allOrders()).filter((o) => o.contractId === contractId); };
  const position = async () => { await sleep(SETTLE_MS); return (await allPositions()).find((p) => p.contractId === contractId); };
  const place = (type: OrderType, side: OrderSide, extra: Record<string, unknown> = {}) =>
    orders.place({ accountId, contractId, type, side, size, ...extra }) as Promise<{ orderId: string }>;
  const modify = (orderId: string, change: Record<string, number>) => orders.modify({ accountId, orderId, ...change });
  const cancel = (orderId: string) => orders.cancel({ accountId, orderId });
  const close = () => positions.closeContract!({ accountId, contractId });

  /** Leaves the symbol as it was found, whatever a step left behind. */
  async function cleanUp(): Promise<string[]> {
    const left: string[] = [];
    for (const o of await mine()) {
      left.push(o.id);
      await cancel(o.id).catch(() => {});
    }
    if (await position()) await close();
    return left;
  }

  // Live updates, through the same socket the app uses
  const events: Record<string, number> = {};
  const server = http.createServer();
  server.on('upgrade', (req, socket, head) => adapter.realtime!.handleUpgrade(req, socket, head));
  await new Promise<void>((done) => server.listen(0, done));
  const feed = new WebSocket(`ws://localhost:${(server.address() as { port: number }).port}`);
  feed.on('message', (raw: Buffer) => { const e = JSON.parse(raw.toString()).event; events[e] = (events[e] ?? 0) + 1; });
  await new Promise((done) => feed.on('open', done));
  feed.send(JSON.stringify({ action: 'subscribeQuotes', contractId }));
  feed.send(JSON.stringify({ action: 'subscribeUser', accountId }));
  await sleep(3_000);

  try {
    await step('candles load', async () => {
      const { bars } = (await marketData.retrieveBars({
        contractId, unit: 2, unitNumber: 1, startTime: new Date(Date.now() - 3_600_000).toISOString(), includePartialBar: true,
      })) as { bars: unknown[] };
      expect(bars.length > 10, 'too few candles', bars.length);
    });

    await step('market buy opens a position', async () => {
      await place(Market, Buy);
      const p = await position();
      expect(p?.type === 1 && Math.abs(p.size - size) < 1e-9, 'wrong position', p);
    });
    await step('close position', async () => {
      await close();
      expect(!await position(), 'position still open');
    });

    await step('limit order: place, move, cancel', async () => {
      const { orderId } = await place(Limit, Buy, { limitPrice: at(0.95) });
      expect((await mine()).some((o) => o.id === orderId), 'order not listed', await mine());
      await modify(orderId, { limitPrice: at(0.96) });
      expect(near((await mine()).find((o) => o.id === orderId)?.limitPrice, at(0.96)), 'order did not move', await mine());
      await cancel(orderId);
      expect((await mine()).length === 0, 'order still listed', await mine());
    });
    await cleanUp();

    await step('limit with stop and target: legs wait, move with the entry, cancel', async () => {
      const { orderId } = await place(Limit, Buy, {
        limitPrice: at(0.95), stopLossBracket: { price: at(0.9) }, takeProfitBrackets: [{ price: at(1.05) }],
      });
      let list = await mine();
      expect(list.length === 3, 'expected entry, stop and target', list);
      await modify(orderId, { limitPrice: at(0.96) });
      list = await mine();
      const stop = list.find((o) => o.status === 8 && o.stopPrice !== undefined);
      expect(near(stop?.stopPrice, at(0.9) + at(0.96) - at(0.95)), 'stop did not move with the entry', list);
      await modify(stop!.id, { stopPrice: at(0.92) });
      list = await mine();
      expect(near(list.find((o) => o.status === 8 && o.stopPrice !== undefined)?.stopPrice, at(0.92)), 'waiting stop did not move', list);
      const target = list.find((o) => o.status === 8 && o.limitPrice !== undefined);
      await cancel(target!.id);
      list = await mine();
      expect(list.length === 2, 'only the target should be gone', list);
      await cancel(orderId);
      expect((await mine()).length === 0, 'orders left behind', await mine());
    });
    await cleanUp();

    await step('market with stop and target (as the app sends them)', async () => {
      const ticks = (factor: number) => Math.round((at(factor) - price) / contract.tickSize);
      await place(Market, Buy, {
        stopLossBracket: { ticks: ticks(0.95), type: Stop, tickSize: contract.tickSize },
        takeProfitBrackets: [{ ticks: ticks(1.05), type: Limit, tickSize: contract.tickSize }],
      });
      expect(!!await position(), 'no position');
      const list = await mine();
      expect(list.length === 2 && list.every((o) => o.status === 1), 'expected a working stop and target', list);
    });
    await step('move stop and target on the position, cancel the target only', async () => {
      let list = await mine();
      await modify(list.find((o) => o.stopPrice !== undefined)!.id, { stopPrice: at(0.96) });
      list = await mine();
      await modify(list.find((o) => o.limitPrice !== undefined)!.id, { limitPrice: at(1.04) });
      list = await mine();
      expect(near(list.find((o) => o.stopPrice !== undefined)?.stopPrice, at(0.96)), 'stop did not move', list);
      expect(near(list.find((o) => o.limitPrice !== undefined)?.limitPrice, at(1.04)), 'target did not move', list);
      await cancel(list.find((o) => o.limitPrice !== undefined)!.id);
      list = await mine();
      expect(list.length === 1 && list[0].stopPrice !== undefined, 'the stop alone should remain', list);
    });
    await step('closing the position leaves no stop behind', async () => {
      await close();
      expect((await mine()).length === 0, 'orders left after closing', await mine());
    });
    await cleanUp();

    await step('two take profits and a stop', async () => {
      await place(Market, Buy, {
        stopLossBracket: { price: at(0.95) }, takeProfitBrackets: [{ price: at(1.04) }, { price: at(1.06) }],
      });
      const list = await mine();
      expect(list.filter((o) => o.limitPrice !== undefined).length === 2, 'expected two targets', list);
      expect(list.filter((o) => o.stopPrice !== undefined).length === 1, 'expected one stop', list);
    });
    await step('closing it leaves nothing behind', async () => {
      await close();
      expect((await mine()).length === 0, 'orders left after closing', await mine());
    });
    await cleanUp();

    await step('stop and limit added to an open position', async () => {
      await place(Market, Buy);
      await sleep(SETTLE_MS);
      const stop = await place(Stop, Sell, { stopPrice: at(0.95) });
      const limit = await place(Limit, Sell, { limitPrice: at(1.05) });
      let list = await mine();
      expect(list.length === 2, 'expected both', list);
      await cancel(stop.orderId);
      await cancel(limit.orderId);
      list = await mine();
      expect(list.length === 0, 'not cancelled', list);
      await close();
    });
    await cleanUp();

    await step('stop entry with stop and target: place, move, cancel', async () => {
      const { orderId } = await place(Stop, Buy, {
        stopPrice: at(1.05), stopLossBracket: { price: at(1.02) }, takeProfitBrackets: [{ price: at(1.1) }],
      });
      let list = await mine();
      expect(list.length === 3, 'expected entry, stop and target', list);
      await modify(orderId, { stopPrice: at(1.06) });
      list = await mine();
      expect(near(list.find((o) => o.id === orderId)?.stopPrice, at(1.06)), 'entry did not move', list);
      await cancel(orderId);
      expect((await mine()).length === 0, 'orders left behind', await mine());
    });
    await cleanUp();

    await step('trade history lists the fills', async () => {
      const found = ((await trades.search({ accountId, startTimestamp: new Date(Date.now() - 600_000).toISOString() })) as
        { trades: { contractId: string }[] }).trades.filter((t) => t.contractId === contractId);
      expect(found.length > 0, 'no fills');
    });

    await step('live updates arrive (price, orders, positions, fills)', async () => {
      for (const name of ['GatewayQuote', 'GatewayUserOrder', 'GatewayUserPosition', 'GatewayUserTrade']) {
        expect(!!events[name], `no ${name}`, events);
      }
    });
  } finally {
    const left = await cleanUp();
    if (left.length) console.log(`Cancelled at the end: ${left.join(', ')}`);
    console.log(`\n${results.filter(Boolean).length} of ${results.length} passed`);
    console.log(`Left on ${contractId}: ${(await mine()).length} orders, ${await position() ? 'a position' : 'no position'}`);
    feed.close();
    adapter.auth.disconnect();
    server.close();
  }
}

main().then(() => process.exit(0), (err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
