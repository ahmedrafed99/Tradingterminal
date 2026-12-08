/**
 * Where "this connection has stopped working" is announced: by a broker's private stream, or by
 * a user's request failing. Nothing checks on a timer. Imports nothing, so the request and
 * socket layers can use it; services/connectionDown acts on the reports.
 */
export interface DownReport {
  reason?: string;
  /** Broker id, used when neither id below is known. */
  exchange?: string;
  accountId?: string;
  connectionId?: string;
  /** The server holds no connection at all (it restarted). */
  notHeld?: boolean;
  /** The stream that reported it down is working again. */
  up?: boolean;
}

const listeners = new Set<(report: DownReport) => void>();

export function onConnectionDown(listener: (report: DownReport) => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function reportConnectionDown(report: DownReport): void {
  listeners.forEach((listener) => listener(report));
}

const ACCOUNT_PATHS = /^\/(orders|positions|accounts|trades)\b/;

/** The account a request was about: in its body or its address. */
function accountOf(url: string, body: unknown): string | undefined {
  const fromUrl = /[?&]accountId=([^&]+)/.exec(url)?.[1];
  if (fromUrl) return decodeURIComponent(fromUrl);
  try {
    const id = (typeof body === 'string' ? JSON.parse(body) : body as { accountId?: unknown })?.accountId;
    return id == null ? undefined : String(id);
  } catch {
    return undefined;
  }
}

/** Reads a failed request's own answer. The server marks the ones a broken connection caused. */
export function noteFailedRequest(
  request: { url?: string; data?: unknown } | undefined,
  answer: { errorMessage?: string; connectionLost?: boolean; notHeld?: boolean } | undefined,
): void {
  const url = request?.url ?? '';
  if (!ACCOUNT_PATHS.test(url) || !(answer?.connectionLost || answer?.notHeld)) return;
  reportConnectionDown({
    reason: answer.errorMessage,
    accountId: accountOf(url, request?.data),
    notHeld: answer.notHeld,
  });
}
