import axios from 'axios';

const TIMEOUT_MS = 15_000;

export async function getJson<T>(url: string, params?: Record<string, string | number>): Promise<T> {
  const res = await axios.get<T>(url, { params, timeout: TIMEOUT_MS });
  return res.data;
}

export async function postJson<T>(url: string, body: unknown): Promise<T> {
  const res = await axios.post<T>(url, body, { timeout: TIMEOUT_MS });
  return res.data;
}

/** Smallest price step we pass to the chart — keeps number→string formatting out of exponent form. */
export const MIN_TICK = 0.000001;

export function toTick(raw: string | number | undefined, fallback = 0.01): number {
  const n = Number(raw);
  if (!isFinite(n) || n <= 0) return fallback;
  return Math.max(n, MIN_TICK);
}

export function toStep(raw: string | number | undefined, fallback = 0.001): number {
  const n = Number(raw);
  if (!isFinite(n) || n <= 0) return fallback;
  return Math.max(n, MIN_TICK);
}
