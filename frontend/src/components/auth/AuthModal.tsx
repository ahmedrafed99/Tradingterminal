import { useState } from 'react';
import { Modal } from '../shared/Modal';
import { Button } from '../shared/Button';
import { XIcon } from '../icons/XIcon';
import { GoogleSignInButton } from './GoogleSignInButton';
import { AuthSlideshow } from './AuthSlideshow';
import { useStore } from '../../store/useStore';
import { identityService } from '../../services/identityService';
import type { AuthView } from '../../store/slices/identitySlice';
import { showToast } from '../../utils/toast';
import { APP_NAME, AUTH_HEADLINE, AUTH_BENEFITS } from '../../constants/brand';

const INPUT_CLS = 'w-full bg-(--color-input) border border-(--color-border) rounded-lg text-sm text-(--color-text-bright) placeholder-(--color-text-dim) focus:outline-none focus:border-(--color-accent)/50 transition-all disabled:opacity-50';
const INPUT_STYLE = { padding: '11px 14px' } as const;
const LINK_CLS = 'text-(--color-accent) hover:underline underline-offset-2 transition-colors cursor-pointer bg-transparent border-none p-0 text-xs';
const FORM_WIDTH = 320;

const TITLES: Record<AuthView, string> = {
  start: 'Log in or sign up',
  signin: 'Welcome back',
  signup: 'Create your account',
  forgot: 'Reset your password',
  reset: 'Choose a new password',
  notice: 'Check your email',
};

function CheckIcon() {
  return (
    <svg width="10" height="10" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M2.5 6.5l2.2 2.2L9.5 3.8" />
    </svg>
  );
}

function OrDivider() {
  return (
    <div className="flex items-center gap-3 text-xs text-(--color-text-dim)">
      <span className="flex-1 border-t border-(--color-border)" />or<span className="flex-1 border-t border-(--color-border)" />
    </div>
  );
}

/**
 * Sign-in / sign-up window. Email first: the user enters an email, we find out whether an
 * account exists, then ask for a password to log in or to create the account.
 */
export function AuthModal() {
  const modal = useStore((s) => s.authModal);
  const googleClientId = useStore((s) => s.googleClientId);
  const closeAuthModal = useStore((s) => s.closeAuthModal);
  const openAuthModal = useStore((s) => s.openAuthModal);
  const setUser = useStore((s) => s.setUser);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!modal) return null;
  const view = modal.view;
  const resetToken = modal.resetToken;

  const showGoogle = !!googleClientId && view === 'start';
  const emailLocked = view === 'signin' || view === 'signup'; // email already chosen; shown as a chip
  const showEmailInput = view === 'start' || view === 'forgot';
  const showPasswordInput = emailLocked || view === 'reset';

  function goTo(next: AuthView) {
    setError(null);
    setPassword('');
    openAuthModal({ view: next });
  }

  /** Runs one action with shared busy/error handling. */
  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong');
    } finally {
      setBusy(false);
    }
  }

  function signedIn(user: Parameters<typeof setUser>[0], welcome: string) {
    setUser(user);
    setPassword('');
    closeAuthModal();
    showToast('success', welcome);
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    void run(async () => {
      if (view === 'start') {
        const status = await identityService.checkEmail(email);
        if (status.exists && !status.hasPassword) {
          throw new Error('This email uses Google sign-in. Use the Google button, or reset your password to add one.');
        }
        goTo(status.exists ? 'signin' : 'signup');
      } else if (view === 'signin') {
        signedIn(await identityService.logIn(email, password), 'Signed in');
      } else if (view === 'signup') {
        const res = await identityService.signUp(email, password);
        setUser(res.user);
        setPassword('');
        openAuthModal({
          view: 'notice',
          notice: {
            title: 'Account created',
            body: `We sent a confirmation link to ${res.user.email}. Confirm it to get email alerts.`,
            devLink: res.devLink,
          },
        });
      } else if (view === 'forgot') {
        const res = await identityService.forgotPassword(email);
        openAuthModal({
          view: 'notice',
          notice: {
            title: 'Reset link sent',
            body: 'If an account exists for that email, a reset link is on its way.',
            devLink: res.devLink,
          },
        });
      } else if (view === 'reset' && resetToken) {
        signedIn(await identityService.resetPassword(resetToken, password), 'Password updated — you are signed in');
      }
    });
  }

  function onGoogle(credential: string) {
    void run(async () => signedIn(await identityService.google(credential), 'Signed in with Google'));
  }

  const submitLabel = { start: 'Continue', signin: 'Log in', signup: 'Create account', forgot: 'Send reset link', reset: 'Save password', notice: '' }[view];

  return (
    <Modal
      onClose={closeAuthModal}
      className="flex bg-(--color-panel) border border-(--color-border) overflow-hidden"
      style={{ width: 780, maxWidth: '94vw', minHeight: 460, maxHeight: '92vh', borderRadius: 16 }}
    >
      {/* What an account gives — hidden on narrow screens */}
      <div
        className="hidden md:flex flex-col shrink-0 relative overflow-hidden border-r border-(--color-border) bg-(--color-bg)"
        style={{ width: 290 }}
      >
        <AuthSlideshow />
        <div className="relative" style={{ padding: '28px 26px' }}>
          <span className="text-base font-semibold text-(--color-text-bright)" style={{ letterSpacing: '-0.01em' }}>{APP_NAME}</span>
          <h3 className="font-semibold text-(--color-text-bright)" style={{ fontSize: 22, lineHeight: 1.2, margin: '28px 0 22px', letterSpacing: '-0.02em' }}>
            {AUTH_HEADLINE.map((line) => <div key={line}>{line}</div>)}
          </h3>
          <ul className="flex flex-col gap-3.5 m-0 p-0" style={{ listStyle: 'none' }}>
            {AUTH_BENEFITS.map((text) => (
              <li key={text} className="flex items-start gap-2.5 text-sm text-(--color-text-bright)" style={{ lineHeight: 1.4 }}>
                <span
                  className="shrink-0 inline-flex items-center justify-center rounded-full text-(--color-buy)"
                  style={{ width: 18, height: 18, marginTop: 1, background: 'color-mix(in srgb, var(--color-buy) 20%, transparent)' }}
                >
                  <CheckIcon />
                </span>
                {text}
              </li>
            ))}
          </ul>
        </div>
      </div>

      <div className="flex-1 min-w-0 flex flex-col">
        <div className="flex justify-end shrink-0" style={{ padding: '16px 18px 0' }}>
          <button
            onClick={closeAuthModal}
            aria-label="Close"
            className="flex items-center justify-center rounded-md text-(--color-text) hover:text-(--color-text-bright) hover:bg-(--color-hover-soft) transition-colors"
            style={{ width: 28, height: 28, border: 'none', background: 'transparent', cursor: 'pointer' }}
          >
            <XIcon size={12} />
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto flex flex-col items-center justify-center" style={{ padding: '4px 32px 24px' }}>
          <div style={{ width: FORM_WIDTH, maxWidth: '100%' }}>
            <h2 className="text-center font-semibold text-(--color-text-bright)" style={{ fontSize: 22, marginBottom: 22 }}>
              {TITLES[view]}
            </h2>

            {view === 'notice' ? (
              <div className="flex flex-col gap-3">
                <div className="text-sm font-medium text-(--color-text)">{modal.notice?.title}</div>
                <p className="text-xs text-(--color-text-muted)" style={{ lineHeight: 1.5 }}>{modal.notice?.body}</p>
                {modal.notice?.devLink && (
                  <div className="rounded-lg border border-(--color-border) bg-(--color-input) text-xs" style={{ padding: 10 }}>
                    <div className="text-(--color-text-dim)" style={{ marginBottom: 4 }}>Local mode — no email is sent. Use this link instead:</div>
                    <a href={modal.notice.devLink} className="text-(--color-text) break-all underline">{modal.notice.devLink}</a>
                  </div>
                )}
                <Button variant="filled" fullWidth onClick={closeAuthModal} style={{ padding: '10px 16px' }}>Done</Button>
              </div>
            ) : (
              <form onSubmit={submit} className="flex flex-col gap-3">
                {showGoogle && (
                  <>
                    <GoogleSignInButton clientId={googleClientId!} onCredential={onGoogle} onError={setError} />
                    <OrDivider />
                  </>
                )}

                {view === 'forgot' && (
                  <p className="text-xs text-(--color-text-muted)" style={{ lineHeight: 1.5 }}>
                    Enter your email and we'll send you a link to choose a new password.
                  </p>
                )}

                {emailLocked && (
                  <div className="flex items-center justify-between rounded-lg border border-(--color-border) bg-(--color-input) text-sm text-(--color-text)" style={{ padding: '10px 14px' }}>
                    <span className="truncate">{email}</span>
                    <button type="button" className={`${LINK_CLS} shrink-0`} style={{ marginLeft: 12 }} onClick={() => goTo('start')}>Change</button>
                  </div>
                )}

                {showEmailInput && (
                  <input
                    type="email"
                    name="email"
                    autoComplete="email"
                    autoFocus
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    disabled={busy}
                    placeholder="name@email.com"
                    className={INPUT_CLS}
                    style={INPUT_STYLE}
                  />
                )}

                {showPasswordInput && (
                  <input
                    type="password"
                    name="password"
                    autoComplete={view === 'signin' ? 'current-password' : 'new-password'}
                    autoFocus
                    required
                    minLength={view === 'signin' ? undefined : 8}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    disabled={busy}
                    placeholder={view === 'signin' ? 'Password' : 'Password (8+ characters)'}
                    className={INPUT_CLS}
                    style={INPUT_STYLE}
                  />
                )}

                {error && <div className="text-xs text-(--color-error)" style={{ lineHeight: 1.4 }}>{error}</div>}

                <Button type="submit" variant="filled" fullWidth disabled={busy} style={{ padding: '10px 16px', fontSize: 14 }}>
                  {busy ? 'Please wait…' : submitLabel}
                </Button>

                {view === 'signin' && (
                  <div className="text-center">
                    <button type="button" className={LINK_CLS} onClick={() => goTo('forgot')}>Forgot password?</button>
                  </div>
                )}
                {(view === 'forgot' || view === 'reset') && (
                  <div className="text-center">
                    <button type="button" className={LINK_CLS} onClick={() => goTo('start')}>Back to log in</button>
                  </div>
                )}
              </form>
            )}
          </div>
        </div>
      </div>
    </Modal>
  );
}
