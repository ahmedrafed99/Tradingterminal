import type { IdentityUser } from '../../services/identityService';

/** 'start' = email first; then 'signin' or 'signup' (password step) depending on whether the account exists. */
export type AuthView = 'start' | 'signin' | 'signup' | 'forgot' | 'reset' | 'notice';

export interface AuthModalState {
  view: AuthView;
  /** Reset token from the emailed link (view === 'reset'). */
  resetToken?: string;
  /** Message + optional dev link shown after an email was "sent" (view === 'notice'). */
  notice?: { title: string; body: string; devLink?: string };
}

export interface IdentitySlice {
  /** Signed-in app user. Never persisted — the session cookie is the source of truth. */
  user: IdentityUser | null;
  /** False until the first /identity/me answer arrives (avoids a flash of "signed out"). */
  identityLoaded: boolean;
  /** Google client id from the backend; null hides the Google button. */
  googleClientId: string | null;
  authModal: AuthModalState | null;
  setUser: (user: IdentityUser | null) => void;
  setIdentityLoaded: (loaded: boolean) => void;
  setGoogleClientId: (id: string | null) => void;
  openAuthModal: (state?: AuthModalState) => void;
  closeAuthModal: () => void;
}

type Set = {
  (partial: Partial<IdentitySlice>): void;
  (fn: (s: IdentitySlice) => Partial<IdentitySlice>): void;
};

export const createIdentitySlice = (set: Set): IdentitySlice => ({
  user: null,
  identityLoaded: false,
  googleClientId: null,
  authModal: null,
  setUser: (user) => set({ user }),
  setIdentityLoaded: (identityLoaded) => set({ identityLoaded }),
  setGoogleClientId: (googleClientId) => set({ googleClientId }),
  openAuthModal: (state = { view: 'start' }) => set({ authModal: state }),
  closeAuthModal: () => set({ authModal: null }),
});
