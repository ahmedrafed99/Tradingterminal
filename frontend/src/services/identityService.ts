import api from './api';

/** The signed-in app user (not a broker account). */
export interface IdentityUser {
  id: number;
  email: string;
  emailVerified: boolean;
  hasPassword: boolean;
  /** App admin — may use the server-wide tools (database, Strategy Lab, live strategies). */
  isAdmin?: boolean;
}

export interface IdentityConfig {
  googleClientId: string | null;
  minPasswordLength: number;
}

/** Present only while the backend uses its local dev outbox instead of sending real email. */
interface DevLinkResult {
  devLink?: string;
}

/**
 * The shared api client already turns failed responses into Errors carrying the server's message,
 * and those messages are written for users ("Wrong email or password") — pass them through.
 * Only low-level network failures get a friendlier text.
 */
function fail(err: unknown): never {
  const msg = err instanceof Error ? err.message : '';
  const isNetwork = !msg || msg === 'Network Error' || msg.startsWith('timeout');
  throw new Error(isNetwork ? 'Could not reach the server. Please try again.' : msg);
}

async function call<T>(fn: () => Promise<{ data: T }>): Promise<T> {
  try {
    return (await fn()).data;
  } catch (err) {
    return fail(err);
  }
}

export const identityService = {
  getConfig: () => call(() => api.get<IdentityConfig & { success: boolean }>('/identity/config')),

  async me(): Promise<IdentityUser | null> {
    const res = await call(() => api.get<{ user: IdentityUser | null }>('/identity/me'));
    return res.user;
  },

  /** Is this email registered, and does it have a password (vs. Google only)? */
  async checkEmail(email: string): Promise<{ exists: boolean; hasPassword: boolean }> {
    return call(() => api.post('/identity/check', { email }));
  },

  async signUp(email: string, password: string): Promise<{ user: IdentityUser } & DevLinkResult> {
    return call(() => api.post('/identity/signup', { email, password }));
  },

  async logIn(email: string, password: string): Promise<IdentityUser> {
    return (await call(() => api.post<{ user: IdentityUser }>('/identity/login', { email, password }))).user;
  },

  async google(credential: string): Promise<IdentityUser> {
    return (await call(() => api.post<{ user: IdentityUser }>('/identity/google', { credential }))).user;
  },

  async logOut(): Promise<void> {
    await call(() => api.post('/identity/logout'));
  },

  async verifyEmail(token: string): Promise<IdentityUser> {
    return (await call(() => api.post<{ user: IdentityUser }>('/identity/verify', { token }))).user;
  },

  resendVerification: () => call(() => api.post<DevLinkResult>('/identity/resend-verification')),

  forgotPassword: (email: string) => call(() => api.post<DevLinkResult>('/identity/forgot', { email })),

  async resetPassword(token: string, password: string): Promise<IdentityUser> {
    return (await call(() => api.post<{ user: IdentityUser }>('/identity/reset', { token, password }))).user;
  },
};
