import type { LiveStrategyInfo } from '../store/slices/liveStrategySlice';

export async function listStrategies(serverUrl: string): Promise<LiveStrategyInfo[]> {
  const res = await fetch(`${serverUrl}/strategies`, { credentials: 'include' });
  if (!res.ok) throw new Error('Failed to fetch strategies');
  return res.json() as Promise<LiveStrategyInfo[]>;
}

export async function startStrategy(
  serverUrl: string,
  strategyId: string,
  config: { accountId: string; contractId: string; contractName?: string; tickSize?: number },
): Promise<LiveStrategyInfo> {
  const res = await fetch(`${serverUrl}/strategies/${strategyId}/start`, {
    credentials: 'include',
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(config),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({})) as { error?: string };
    throw new Error(err.error ?? 'Failed to start strategy');
  }
  return res.json() as Promise<LiveStrategyInfo>;
}

export async function stopStrategy(
  serverUrl: string,
  strategyId: string,
): Promise<LiveStrategyInfo> {
  const res = await fetch(`${serverUrl}/strategies/${strategyId}/stop`, {
    credentials: 'include',
    method: 'POST',
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({})) as { error?: string };
    throw new Error(err.error ?? 'Failed to stop strategy');
  }
  return res.json() as Promise<LiveStrategyInfo>;
}

export async function testStrategySignal(
  serverUrl: string,
  strategyId: string,
  direction: 'long' | 'short',
): Promise<void> {
  const res = await fetch(`${serverUrl}/strategies/${strategyId}/test-signal`, {
    credentials: 'include',
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ direction }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({})) as { error?: string };
    throw new Error(err.error ?? 'Failed to execute test signal');
  }
}

export interface StrategySSEHandlers {
  onSnapshot: (strategies: LiveStrategyInfo[]) => void;
  onUpdate: (strategy: LiveStrategyInfo) => void;
}

export function subscribeStrategies(serverUrl: string, handlers: StrategySSEHandlers): EventSource {
  const es = new EventSource(`${serverUrl}/strategies/events`, { withCredentials: true });
  es.addEventListener('snapshot', (e: Event) => {
    handlers.onSnapshot(JSON.parse((e as MessageEvent<string>).data) as LiveStrategyInfo[]);
  });
  es.addEventListener('update', (e: Event) => {
    handlers.onUpdate(JSON.parse((e as MessageEvent<string>).data) as LiveStrategyInfo);
  });
  return es;
}
