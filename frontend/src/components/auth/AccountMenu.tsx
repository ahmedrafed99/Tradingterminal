import { useRef, useState } from 'react';
import { Dropdown } from '../shared/Dropdown';
import { MenuItem } from '../shared/MenuItem';
import { UserIcon } from '../icons/UserIcon';
import { useClickOutside } from '../../hooks/useClickOutside';
import { useStore } from '../../store/useStore';
import { identityService } from '../../services/identityService';
import { showToast, errorMessage } from '../../utils/toast';

interface AccountMenuProps {
  size?: number;
  className?: string;
  style?: React.CSSProperties;
}

/**
 * The user icon: opens sign-in when signed out; when signed in, shows the user's
 * initial and a menu (email, confirm-email reminder, sign out).
 */
export function AccountMenu({ size = 16, className = '', style }: AccountMenuProps) {
  const user = useStore((s) => s.user);
  const openAuthModal = useStore((s) => s.openAuthModal);
  const setUser = useStore((s) => s.setUser);

  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useClickOutside(ref, open, () => setOpen(false));

  async function signOut() {
    setOpen(false);
    try {
      await identityService.logOut();
      setUser(null);
      // Drop this account's settings from the browser so the next person (or guest) starts clean,
      // then reload so the app comes back in its default state.
      // Clear at the very last moment (pagehide): the store keeps writing itself back to storage on every
      // update (live prices etc.), so an earlier removeItem gets overwritten before the reload happens.
      const clearBrowserCopy = () => {
        try { localStorage.removeItem('chart-store'); } catch { /* storage unavailable */ }
      };
      window.addEventListener('pagehide', clearBrowserCopy, { once: true });
      clearBrowserCopy();
      window.location.reload();
    } catch (err) {
      showToast('error', 'Could not sign out', errorMessage(err));
    }
  }

  async function resend() {
    setOpen(false);
    try {
      const res = await identityService.resendVerification();
      openAuthModal({
        view: 'notice',
        notice: {
          title: 'Confirmation sent',
          body: `We sent a new confirmation link to ${user?.email}.`,
          devLink: res.devLink,
        },
      });
    } catch (err) {
      showToast('error', 'Could not send the email', errorMessage(err));
    }
  }

  if (!user) {
    return (
      <button onClick={() => openAuthModal()} className={className} style={style} title="Sign in">
        <UserIcon size={size} />
      </button>
    );
  }

  return (
    <div ref={ref} className="relative self-stretch flex items-center">
      <button onClick={() => setOpen((o) => !o)} className={className} style={style} title={user.email}>
        <span
          className="inline-flex items-center justify-center rounded-full bg-(--color-border) text-(--color-text) font-semibold"
          style={{ width: size + 4, height: size + 4, fontSize: Math.round(size * 0.65) }}
        >
          {user.email.charAt(0).toUpperCase()}
        </span>
      </button>
      {open && (
        <Dropdown align="right" minWidth={220} style={{ padding: '4px 0' }}>
          <div className="text-xs text-(--color-text-muted) truncate" style={{ padding: '8px 16px 6px', maxWidth: 260 }}>
            {user.email}
          </div>
          {!user.emailVerified && (
            <MenuItem onClick={resend}>Confirm your email</MenuItem>
          )}
          <MenuItem onClick={signOut}>Sign out</MenuItem>
        </Dropdown>
      )}
    </div>
  );
}
