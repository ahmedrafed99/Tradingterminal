import type { Response } from 'express';
import { memberIds } from './analysisAccess';

/**
 * Live stream per signed-in user (GET /analyses/events). Carries every shared analysis the
 * user is in, so a browser needs one connection however many analyses are open.
 */
export type AnalysisEvent =
  | 'drawing.upserted'
  | 'drawing.deleted'
  | 'analysis.updated'
  | 'members.changed'
  | 'access.removed'
  | 'invited'
  | 'invited.batch'
  // Shared watchlists (same stream)
  | 'watchlist.added'
  | 'watchlist.updated'
  | 'watchlist.drawings'
  | 'watchlist.removed'
  | 'watchlist.owner';

const clients = new Map<number, Set<Response>>();
const HEARTBEAT_MS = 25_000;

export function addClient(userId: number, res: Response): void {
  let set = clients.get(userId);
  if (!set) clients.set(userId, (set = new Set()));
  set.add(res);
  const beat = setInterval(() => res.write(': ping\n\n'), HEARTBEAT_MS);
  const cleanup = () => {
    clearInterval(beat);
    set!.delete(res);
    if (set!.size === 0) clients.delete(userId);
  };
  res.on('close', cleanup);
  res.on('error', cleanup);
}

export function sendToUser(userId: number, event: AnalysisEvent, data: unknown): void {
  const set = clients.get(userId);
  if (!set) return;
  const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const res of set) res.write(payload);
}

/** Sends to every member of an analysis (the sender's own tabs too; browsers ignore echoes). */
export function sendToAnalysis(analysisId: string, event: AnalysisEvent, data: unknown): void {
  for (const id of memberIds(analysisId)) sendToUser(id, event, data);
}
