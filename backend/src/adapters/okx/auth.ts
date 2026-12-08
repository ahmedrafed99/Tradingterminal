import { LoginError, type ConnectParams, type ExchangeAuth } from '../types';
import { OkxError, type OkxClient, type OkxState } from './client';
import { OKX_REGIONS } from './networks';
import type { OkxInstruments } from './instruments';
import { tradingBlock, type OkxAccountConfig } from './restrictions';

/** The key may simply live on another region, or belong to the other network. */
const TRY_NEXT_REGION = new Set(['50101', '50111', '50119']);
/** How long the account's permissions and mode are trusted before asking again. */
const RECHECK_MS = 30_000;

function loginProblem(err: OkxError, isDemo: boolean): string {
  switch (err.code) {
    case '50101': return isDemo
      ? 'This is not a demo key. Create it inside Demo trading on OKX, or choose Live.'
      : 'This is a demo key. Choose Demo, or create a live key on OKX.';
    case '50105': return 'Wrong passphrase.';
    case '50110': return "OKX blocked this server's IP address. Add it to the key's trusted IPs, or remove the restriction.";
    case '50111':
    case '50119': return `OKX doesn't know this API key. Check it, and that it is a ${isDemo ? 'demo' : 'live'} key.`;
    case '50113': return 'OKX rejected the signature. Check the secret key.';
    default: return err.message;
  }
}

export function createAuth(state: OkxState, client: OkxClient, instruments: OkxInstruments) {
  let remember = true;
  let checkedAt = 0;

  /** Asks OKX what the account may do. */
  async function check(): Promise<OkxAccountConfig> {
    const [config] = await client.get<OkxAccountConfig[]>('/api/v5/account/config');
    // An account in Spot mode may be refused the perpetual list altogether
    const perpetuals = config.acctLv === '1' ? 0 : (await instruments.all()).size;
    state.blocked = tradingBlock(config, perpetuals);
    checkedAt = Date.now();
    return config;
  }

  const auth: ExchangeAuth = {
    async connect({ credentials }: ConnectParams) {
      const apiKey = credentials['apiKey']?.trim();
      const secretKey = credentials['secretKey']?.trim();
      const passphrase = credentials['passphrase'];
      if (!apiKey || !secretKey || !passphrase) throw new LoginError('Enter the API key, secret key and passphrase.');
      Object.assign(state, { apiKey, secretKey, passphrase });

      const saved = OKX_REGIONS.find((r) => r.id === credentials['region']);
      const regions = saved ? [saved, ...OKX_REGIONS.filter((r) => r !== saved)] : OKX_REGIONS;
      let problem: OkxError | null = null;
      for (const region of regions) {
        state.region = region;
        instruments.clear();
        try {
          const config = await check();
          state.uid = config.uid;
          state.label = credentials['label']?.trim() || null;
          remember = credentials['remember'] !== 'false';
          return;
        } catch (err) {
          if (!(err instanceof OkxError)) throw new LoginError(err instanceof Error ? err.message : 'OKX could not be reached');
          // "Wrong network" says more than the "unknown key" other regions answer
          if (problem?.code !== '50101') problem = err;
          if (!TRY_NEXT_REGION.has(err.code)) break;
        }
      }
      auth.disconnect();
      throw new LoginError(loginProblem(problem!, state.isDemo));
    },

    /** The server keeps the key (encrypted) so it never has to go back to the browser. */
    onLoginChange(save) {
      if (!remember || !state.apiKey) return;
      save({
        apiKey: state.apiKey,
        secretKey: state.secretKey!,
        passphrase: state.passphrase!,
        region: state.region.id,
        wallet: state.uid!,
        ...(state.label ? { label: state.label } : {}),
      });
    },

    disconnect() {
      Object.assign(state, { apiKey: null, secretKey: null, passphrase: null, uid: null, blocked: null });
      instruments.clear();
    },

    isConnected() {
      return state.uid !== null;
    },

    setLabel(label: string) {
      state.label = label || null;
    },

    accountKey() {
      return state.uid!;
    },

    getStatus() {
      return {
        connected: state.uid !== null,
        label: state.label ?? undefined,
        baseUrl: state.region.restUrl,
      };
    },
  };

  return {
    auth,
    /** Picks up a mode or permission changed on OKX, without reconnecting. */
    async recheck(): Promise<void> {
      if (Date.now() - checkedAt >= RECHECK_MS) await check();
    },
  };
}
