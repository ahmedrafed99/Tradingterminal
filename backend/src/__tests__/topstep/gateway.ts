/** A stand-in for the TopstepX gateway: tests mock axios and read back what the app sent it. */
import { vi, type Mock } from 'vitest';
import axios from 'axios';
import { createProjectXAdapter } from '../../adapters/projectx';

export const GATEWAY = 'https://api.topstepx.com';
export const CHART_API = 'https://chartapi.topstepx.com';

type Reply = (url: string, body: unknown) => unknown;

const defaults: Reply = (url) => {
  if (url.endsWith('/api/Auth/loginKey')) return { success: true, token: 'token', userId: 1 };
  if (url.endsWith('/api/Account/search')) return { success: true, accounts: [{ id: 7, name: 'Combine' }] };
  if (url.endsWith('/api/Position/searchOpen')) return { success: true, positions: [] };
  return { success: true, orderId: 555 };
};

export function useGateway(reply: (url: string, body: unknown) => unknown = () => undefined) {
  const answer = async (url: string, body: unknown) => ({ data: reply(url, body) ?? defaults(url, body) });
  (axios.post as Mock).mockImplementation(answer);
  (axios.get as Mock).mockImplementation((url: string) => answer(url, undefined));
}

/** Requests sent to one gateway path, as their bodies. */
export const sentTo = (path: string) =>
  (axios.post as Mock).mock.calls.filter(([url]) => url === `${GATEWAY}${path}`).map(([, body]) => body);

export async function connectedAdapter() {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  const adapter = createProjectXAdapter();
  await adapter.auth.connect({ exchange: 'projectx', credentials: { username: 'trader', apiKey: 'key' } });
  return adapter;
}
