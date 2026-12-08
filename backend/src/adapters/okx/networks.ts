/**
 * Live and demo are separate connections: each has its own id, saved login, contract ids
 * and browser socket. An account also belongs to one of OKX's regions, which have their own
 * hosts; a key only exists on its own region, so it is found at sign-in.
 */
export interface OkxNetwork {
  /** Exchange id. */
  id: string;
  label: string;
  isDemo: boolean;
  wsPath: string;
}

export const OKX_LIVE: OkxNetwork = { id: 'okx', label: 'OKX', isDemo: false, wsPath: '/ws/okx' };
export const OKX_DEMO: OkxNetwork = { id: 'okx-demo', label: 'OKX demo', isDemo: true, wsPath: '/ws/okx-demo' };
export const OKX_NETWORKS = [OKX_LIVE, OKX_DEMO];

export interface OkxRegion {
  id: string;
  restUrl: string;
  wsHost: { live: string; demo: string };
}

/** Tried in this order at sign-in. */
export const OKX_REGIONS: OkxRegion[] = [
  { id: 'global', restUrl: 'https://www.okx.com', wsHost: { live: 'ws.okx.com', demo: 'wspap.okx.com' } },
  { id: 'eea', restUrl: 'https://eea.okx.com', wsHost: { live: 'wseea.okx.com', demo: 'wseeapap.okx.com' } },
  { id: 'us', restUrl: 'https://us.okx.com', wsHost: { live: 'wsus.okx.com', demo: 'wsuspap.okx.com' } },
];

export const wsUrl = (region: OkxRegion, isDemo: boolean, channel: 'public' | 'private' | 'business') =>
  `wss://${isDemo ? region.wsHost.demo : region.wsHost.live}:8443/ws/v5/${channel}`;
