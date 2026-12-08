import axios from 'axios';
import { createHmac } from 'crypto';
import { OKX_REGIONS, type OkxRegion } from './networks';

/** Everything one connection knows about itself. */
export interface OkxState {
  apiKey: string | null;
  secretKey: string | null;
  passphrase: string | null;
  uid: string | null;
  region: OkxRegion;
  isDemo: boolean;
  label?: string | null;
  /** Why this account can't trade here, in words for the user; null when it can. */
  blocked: string | null;
}

/** An answer OKX refused, with its code. */
export class OkxError extends Error {
  constructor(public code: string, message: string) {
    super(`OKX: ${message}`);
  }
}

interface Envelope<T> {
  code: string;
  msg: string;
  data: T;
}

export const sign = (secret: string, message: string) =>
  createHmac('sha256', secret).update(message).digest('base64');

const TIMEOUT_MS = 15_000;

/** The reason inside a refusal: batch and order calls carry it per item. */
function refusal(env: Envelope<unknown>): OkxError {
  const item = Array.isArray(env.data)
    ? (env.data as { sCode?: string; sMsg?: string }[]).find((d) => d.sCode && d.sCode !== '0')
    : undefined;
  return new OkxError(item?.sCode ?? env.code, item?.sMsg || env.msg || `request refused (${env.code})`);
}

export function createClient(state: OkxState) {
  async function request<T>(method: 'GET' | 'POST', path: string, options: {
    query?: Record<string, string | undefined>;
    body?: unknown;
    signed: boolean;
  }): Promise<T> {
    const params = Object.entries(options.query ?? {}).filter((e): e is [string, string] => e[1] != null);
    const requestPath = params.length ? `${path}?${new URLSearchParams(params)}` : path;
    const body = options.body === undefined ? '' : JSON.stringify(options.body);

    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (state.isDemo) headers['x-simulated-trading'] = '1';
    if (options.signed) {
      if (!state.apiKey || !state.secretKey || !state.passphrase) throw new Error('OKX is not connected');
      const timestamp = new Date().toISOString();
      headers['OK-ACCESS-KEY'] = state.apiKey;
      headers['OK-ACCESS-PASSPHRASE'] = state.passphrase;
      headers['OK-ACCESS-TIMESTAMP'] = timestamp;
      headers['OK-ACCESS-SIGN'] = sign(state.secretKey, `${timestamp}${method}${requestPath}${body}`);
    }

    // The request config holds the key, so axios errors are never passed on
    let env: Envelope<T> | undefined;
    try {
      const res = await axios.request<Envelope<T>>({
        method,
        url: `${state.region.restUrl}${requestPath}`,
        data: body || undefined,
        headers,
        timeout: TIMEOUT_MS,
        validateStatus: () => true,
      });
      env = res.data;
      if (typeof env?.code !== 'string') throw new Error(`HTTP ${res.status}`);
    } catch (err) {
      throw new Error(`OKX could not be reached (${err instanceof Error ? err.message : 'network error'})`);
    }
    if (env.code !== '0') throw refusal(env);
    return env.data;
  }

  return {
    hasKey: () => !!state.apiKey,
    /** Public data, no key needed. */
    public: <T>(path: string, query?: Record<string, string | undefined>) =>
      request<T>('GET', path, { query, signed: false }),
    get: <T>(path: string, query?: Record<string, string | undefined>) =>
      request<T>('GET', path, { query, signed: true }),
    post: <T>(path: string, body: unknown) => request<T>('POST', path, { body, signed: true }),
    accountId(): string {
      if (!state.uid) throw new Error('OKX is not connected');
      return `${state.isDemo ? 'okx-demo' : 'okx'}:${state.uid}`;
    },
    regions: OKX_REGIONS,
  };
}

export type OkxClient = ReturnType<typeof createClient>;
