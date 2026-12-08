/**
 * Turns the reason a broker connection failed into a short title and a plain next step.
 * Settings, the chart and symbol search all word failures through here.
 */
export interface ConnectionError {
  title: string;
  detail: string;
}

const KNOWN: { match: RegExp; title: string; detail: (broker: string) => string }[] = [
  {
    match: /\bIP\b/,
    title: 'IP address not allowed',
    detail: (b) => `Turn your VPN on or off, or add this address to the key's trusted IPs on ${b}.`,
  },
  {
    match: /^Authentication failed$|status code 401/,
    title: 'Sign-in refused',
    detail: (b) => `Check that your ${b} login is still valid.`,
  },
  {
    match: /Network Error|ECONN|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|could not be reached|timed out|socket hang up|status code 50\d/i,
    title: "Couldn't reach the server",
    detail: () => 'Check your internet connection and try again.',
  },
];

/** An unrecognised reason is shown as it came. */
export function explainConnectionError(reason: string, broker: string): ConnectionError {
  const known = KNOWN.find((k) => k.match.test(reason));
  return known ? { title: known.title, detail: known.detail(broker) } : { title: "Couldn't connect", detail: reason };
}
