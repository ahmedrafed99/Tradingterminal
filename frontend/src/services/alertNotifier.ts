/**
 * Delivers fired price alerts to the user:
 *   - in-app toast (always)
 *   - a short chime (optional, uses the Sound tab volume)
 *   - a desktop notification (optional, needs browser permission)
 *
 * Preferences live in localStorage (per browser — desktop permission is per browser too).
 * With several tabs open, every tab shows the toast but only one plays the
 * sound and shows the desktop notification.
 */

import { showToast } from '../utils/toast';
import { audioService } from './audioService';
import type { AlertConditionType, AlertFiredEvent } from './alertService';

/** Past-tense wording for each condition, e.g. "crossed above". */
const CONDITION_PAST: Record<AlertConditionType, string> = {
  crosses_above: 'crossed above',
  crosses_below: 'crossed below',
  closes_above: 'closed above',
  closes_below: 'closed below',
};

const SETTINGS_KEY = 'alert-notification-settings';
const CLAIM_PREFIX = 'alert-fired-claim:';
const CLAIM_TTL_MS = 60_000;
const TOAST_MS = 10_000;

export interface AlertNotificationSettings {
  sound: boolean;
  desktop: boolean;
}

const DEFAULTS: AlertNotificationSettings = { sound: true, desktop: false };

/** 'unsupported' when the browser has no Notification API (or the page isn't secure). */
export type DesktopPermission = NotificationPermission | 'unsupported';

// ── Settings ───────────────────────────────────────────────────────

function loadSettings(): AlertNotificationSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (raw) {
      const p = JSON.parse(raw);
      return {
        sound: typeof p.sound === 'boolean' ? p.sound : DEFAULTS.sound,
        desktop: typeof p.desktop === 'boolean' ? p.desktop : DEFAULTS.desktop,
      };
    }
  } catch { /* ignore */ }
  return { ...DEFAULTS };
}

let settings = loadSettings();
const changeListeners = new Set<() => void>();

function saveSettings(): void {
  try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)); } catch { /* ignore */ }
  for (const fn of changeListeners) fn();
}

// ── Desktop permission ─────────────────────────────────────────────

export function getDesktopPermission(): DesktopPermission {
  if (typeof window === 'undefined' || !('Notification' in window) || !window.isSecureContext) return 'unsupported';
  return Notification.permission;
}

/**
 * Ask for desktop-notification permission. Call only from a user action
 * (e.g. turning the setting on) — browsers ignore or penalise unprompted asks.
 */
export async function requestDesktopPermission(): Promise<DesktopPermission> {
  const current = getDesktopPermission();
  if (current !== 'default') return current;
  try {
    return await Notification.requestPermission();
  } catch {
    return getDesktopPermission();
  }
}

// ── Chime (synthesised — no audio file needed) ─────────────────────

let audioCtx: AudioContext | null = null;

function playChime(): void {
  const volume = audioService.getVolume();
  if (volume <= 0) return;
  try {
    audioCtx ??= new AudioContext();
    const ctx = audioCtx;
    if (ctx.state === 'suspended') void ctx.resume();
    const start = ctx.currentTime + 0.02;
    // Two rising notes, each with a quick attack and soft decay.
    [880, 1318.5].forEach((freq, i) => {
      const t = start + i * 0.16;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0, t);
      gain.gain.linearRampToValueAtTime(0.35 * volume, t + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.45);
      osc.connect(gain).connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.5);
    });
  } catch { /* audio blocked or unsupported */ }
}

// ── Cross-tab de-duplication ───────────────────────────────────────

/** True for the first tab to see this fire; other tabs skip sound + desktop. */
function claimFire(key: string): boolean {
  try {
    const now = Date.now();
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const k = localStorage.key(i);
      if (k?.startsWith(CLAIM_PREFIX) && now - Number(localStorage.getItem(k)) > CLAIM_TTL_MS) {
        localStorage.removeItem(k);
      }
    }
    const full = CLAIM_PREFIX + key;
    if (localStorage.getItem(full)) return false;
    localStorage.setItem(full, String(now));
  } catch { /* storage unavailable — just notify */ }
  return true;
}

// ── Formatting ─────────────────────────────────────────────────────

function fmtPrice(n: number): string {
  return n.toLocaleString(undefined, { maximumFractionDigits: 8 });
}

function describe(ev: AlertFiredEvent): { title: string; detail: string } {
  const { alert, price } = ev;
  const symbol = alert.contractName || alert.contractId.split(':').pop() || alert.contractId;
  const title = `${symbol} ${CONDITION_PAST[alert.conditionType]} ${fmtPrice(alert.triggerPrice)}`;
  const parts = [`Price ${fmtPrice(price)}`, alert.timeframe];
  if (alert.label) parts.unshift(alert.label);
  return { title, detail: parts.join(' · ') };
}

function showDesktop(ev: AlertFiredEvent, title: string, body: string): void {
  if (getDesktopPermission() !== 'granted') return;
  try {
    const n = new Notification(title, {
      body,
      tag: `alert-${ev.alert.id}`,
      icon: `${import.meta.env.BASE_URL}favicon.svg`,
    });
    n.onclick = () => { window.focus(); n.close(); };
  } catch { /* some browsers only allow notifications from a service worker */ }
}

// ── Public API ─────────────────────────────────────────────────────

export const alertNotifier = {
  getSettings(): AlertNotificationSettings {
    return { ...settings };
  },

  /** Turning desktop on asks for permission; it stays off if the browser refuses. */
  async setDesktop(on: boolean): Promise<DesktopPermission> {
    if (!on) {
      settings = { ...settings, desktop: false };
      saveSettings();
      return getDesktopPermission();
    }
    const perm = await requestDesktopPermission();
    settings = { ...settings, desktop: perm === 'granted' };
    saveSettings();
    return perm;
  },

  setSound(on: boolean): void {
    settings = { ...settings, sound: on };
    saveSettings();
  },

  onChange(fn: () => void): () => void {
    changeListeners.add(fn);
    return () => { changeListeners.delete(fn); };
  },

  /** Play the chime regardless of settings (for the settings "Test" button). */
  previewSound(): void {
    playChime();
  },

  /** Deliver a fired alert through every channel the user enabled. */
  notify(ev: AlertFiredEvent): void {
    const { title, detail } = describe(ev);
    showToast('info', title, detail, TOAST_MS);

    if (!claimFire(`${ev.alert.id}:${ev.firedAt}`)) return;
    if (settings.sound) playChime();
    if (settings.desktop) showDesktop(ev, title, detail);
  },
};

// Keep settings in sync when another tab changes them.
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => {
    if (e.key !== SETTINGS_KEY) return;
    settings = loadSettings();
    for (const fn of changeListeners) fn();
  });
}
