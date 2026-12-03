import { authService } from './authService';
import type { CredentialProfile } from './credentialService';
import { brokerIdOf, getBroker } from '../constants/brokers';

/** Connect a saved login, whichever broker it belongs to. */
export function connectSavedProfile(p: CredentialProfile): Promise<void> {
  const exchange = brokerIdOf(p);
  return getBroker(exchange)?.login === 'oauth'
    ? authService.reconnectSaved(exchange)
    : authService.connect(p.userName, p.apiKey, p.baseUrl);
}
