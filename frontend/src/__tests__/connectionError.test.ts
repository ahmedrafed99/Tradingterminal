/**
 * Connection failures are worded for the user, not shown as raw server text.
 */
import { describe, it, expect } from 'vitest';
import { explainConnectionError } from '../utils/connectionError';

describe('connection error wording', () => {
  it('names an IP restriction and what to do', () => {
    const e = explainConnectionError("OKX blocked this server's IP address. Add it to the key's trusted IPs, or remove the restriction.", 'OKX');
    expect(e.title).toBe('IP address not allowed');
    expect(e.detail).toContain('VPN');
  });

  it('keeps a reason it does not recognise', () => {
    expect(explainConnectionError('Passphrase is wrong', 'OKX')).toEqual({ title: "Couldn't connect", detail: 'Passphrase is wrong' });
  });
});
