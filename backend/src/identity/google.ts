import axios from 'axios';

export function getGoogleClientId(): string | null {
  return process.env.GOOGLE_CLIENT_ID || null;
}

export interface GoogleProfile {
  sub: string;
  email: string;
  emailVerified: boolean;
}

/**
 * Verifies a Google Identity Services ID token ("credential") with Google's own endpoint
 * and checks it was issued for OUR client id — a token minted for another app must not log anyone in.
 */
export async function verifyGoogleIdToken(idToken: string): Promise<GoogleProfile> {
  const clientId = getGoogleClientId();
  if (!clientId) throw new Error('Google sign-in is not configured');

  const res = await axios.get<Record<string, string>>('https://oauth2.googleapis.com/tokeninfo', {
    params: { id_token: idToken },
    timeout: 10_000,
  });
  const t = res.data;

  if (t['aud'] !== clientId) throw new Error('Google token was issued for a different app');
  if (t['iss'] !== 'accounts.google.com' && t['iss'] !== 'https://accounts.google.com') throw new Error('Unexpected token issuer');
  if (!t['sub'] || !t['email']) throw new Error('Google token is missing account details');

  return { sub: t['sub'], email: t['email'].toLowerCase(), emailVerified: t['email_verified'] === 'true' };
}
