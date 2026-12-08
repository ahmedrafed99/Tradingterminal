/**
 * When markets are open. The only source: ask `getSchedule(contract)` (or `useMarketStatus`),
 * never work hours out elsewhere. Which hours a broker has is set in constants/brokers.
 */
import { useState, useEffect } from 'react';
import { marketHoursOfContract, type MarketHoursId } from '../constants/brokers';
import { isViewOnlyId } from './viewOnly';
import type { Contract } from '../services/marketDataService';

// Cached formatters for NY timezone conversion — avoids per-call Intl allocation
const fmtNY = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York' });
const fmtNYWithMin = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York',
  year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
});

// ---------------------------------------------------------------------------
// Holiday store — populated imperatively after API fetch
// ---------------------------------------------------------------------------

interface HolidayInfo {
  name: string;
  closesAt: string;   // CT time e.g. "11:45", or "closed" for full-day
  fullClose: boolean;
}

let _holidayInfo: Map<string, HolidayInfo> = new Map();

export function setHolidays(holidays: { date: string; name: string; closesAt: string; fullClose: boolean }[]): void {
  _holidayInfo = new Map(holidays.map(h => [h.date, { name: h.name, closesAt: h.closesAt, fullClose: h.fullClose }]));
}

export function getTodayET(): string {
  const parts = fmtNYWithMin.formatToParts(new Date());
  const get = (t: string) => parts.find(p => p.type === t)!.value;
  return `${get('year')}-${get('month')}-${get('day')}`;
}

export function isHolidayToday(): { holiday: false } | { holiday: true; name: string; closesAt: string; fullClose: boolean } {
  const today = getTodayET();
  const info = _holidayInfo.get(today);
  if (info) return { holiday: true, ...info };
  return { holiday: false };
}

export function getHolidayName(dateStr: string): string | undefined {
  return _holidayInfo.get(dateStr)?.name;
}

/** Convert CT "HH:MM" to ET hour+minute (CT + 1 = ET). */
function ctToET(ct: string): { hour: number; minute: number } {
  const [hh, mm] = ct.split(':').map(Number);
  return { hour: hh + 1, minute: mm };
}

// ---------------------------------------------------------------------------

/** Extract ET day-of-week, hour, minute, and second from the current time. */
function getETComponents(): { day: number; hour: number; minute: number; second: number } {
  const parts = fmtNYWithMin.formatToParts(new Date());
  const get = (t: string) => Number(parts.find(p => p.type === t)!.value);
  const month = get('month');
  const dayOfMonth = get('day');
  const year = get('year');
  const hour = get('hour') % 24; // hour12:false can return 24 for midnight in some engines
  const minute = get('minute');
  const second = get('second');
  // Build a UTC date from ET date components just to get day-of-week
  const day = new Date(Date.UTC(year, month - 1, dayOfMonth)).getUTCDay();
  return { day, hour, minute, second };
}

/**
 * CME futures hours, in New York time. Closed:
 *   - Weekend:           Friday 17:00 → Sunday 18:00
 *   - Daily maintenance: 17:00–18:00
 *   - Holidays:          all day, or from the early close
 */
function isCmeOpen(day: number, hour: number, minute: number, holiday: HolidayInfo | undefined): boolean {
  if (holiday) {
    if (holiday.fullClose) return false;
    const closeET = ctToET(holiday.closesAt);
    if (hour > closeET.hour || (hour === closeET.hour && minute >= closeET.minute)) return false;
  }
  if (day === 6) return false;
  if (day === 5 && hour >= 17) return false;
  if (day === 0 && hour < 18) return false;
  return hour !== 17;
}

/** Whether CME futures are open now. */
export function isFuturesMarketOpen(): boolean {
  const { day, hour, minute } = getETComponents();
  return isCmeOpen(day, hour, minute, _holidayInfo.get(getTodayET()));
}

/**
 * Trading-hours-only duration between two timestamps in milliseconds.
 * Excludes CME closed periods:
 *   - Weekend: Friday 17:00 ET → Sunday 18:00 ET
 *   - Daily maintenance: Mon–Thu 17:00–18:00 ET
 */
export function tradingDurationMs(entryIso: string, exitIso: string): number {
  const entryMs = new Date(entryIso).getTime();
  const exitMs = new Date(exitIso).getTime();
  const wallMs = exitMs - entryMs;
  if (wallMs <= 0) return 0;
  if (wallMs < 3_600_000) return wallMs; // < 1h can't span a closed window

  function computeOffset(utcMs: number): number {
    const utcDate = new Date(utcMs);
    const ny = new Date(fmtNY.format(utcDate));
    return ny.getTime() - utcDate.getTime();
  }

  function isClosed(utcMs: number, offset: number): boolean {
    const ny = new Date(utcMs + offset);
    const day = ny.getUTCDay();
    const hour = ny.getUTCHours();

    // Holiday check
    const yyyy = ny.getUTCFullYear();
    const mm = String(ny.getUTCMonth() + 1).padStart(2, '0');
    const dd = String(ny.getUTCDate()).padStart(2, '0');
    return !isCmeOpen(day, hour, ny.getUTCMinutes(), _holidayInfo.get(`${yyyy}-${mm}-${dd}`));
  }

  const STEP = 60_000; // 1-minute resolution
  let offset = computeOffset(entryMs);
  let lastOffsetCheck = entryMs;
  let closedMs = 0;

  for (let t = entryMs; t < exitMs; t += STEP) {
    if (t - lastOffsetCheck > 43_200_000) {
      offset = computeOffset(t);
      lastOffsetCheck = t;
    }
    if (isClosed(t, offset)) {
      closedMs += Math.min(STEP, exitMs - t);
    }
  }

  return Math.max(0, wallMs - closedMs);
}

/** Whether CME futures were (or will be) open at a UTC seconds timestamp. */
export function isTimestampInCMETradingSession(utcSec: number): boolean {
  const parts = fmtNYWithMin.formatToParts(new Date(utcSec * 1000));
  const get = (t: string) => Number(parts.find(p => p.type === t)!.value);
  const year = get('year'), month = get('month'), dayOfMonth = get('day');
  const hour = get('hour') % 24;
  const minute = get('minute');
  const day = new Date(Date.UTC(year, month - 1, dayOfMonth)).getUTCDay();
  const mm = String(month).padStart(2, '0');
  const dd = String(dayOfMonth).padStart(2, '0');
  return isCmeOpen(day, hour, minute, _holidayInfo.get(`${year}-${mm}-${dd}`));
}

/**
 * Returns the UTC seconds timestamp for the start of the current CME session (18:00 ET).
 * If current ET hour >= 18: today's 18:00 ET; otherwise yesterday's 18:00 ET.
 */
export function getCurrentSessionStartSec(): number {
  const now = Date.now();
  const parts = fmtNYWithMin.formatToParts(new Date(now));
  const get = (t: string) => Number(parts.find(p => p.type === t)!.value);
  const year = get('year'), month = get('month'), day = get('day');
  const hour = get('hour') % 24;

  // Session started today (if current ET hour >= 18) or yesterday
  const startDayUtc = hour >= 18
    ? Date.UTC(year, month - 1, day)
    : Date.UTC(year, month - 1, day - 1);

  // Find UTC ms where ET hour = 18 (EDT = UTC-4 → UTC 22:00; EST = UTC-5 → UTC 23:00)
  for (const utcH of [22, 23]) {
    const candidateMs = startDayUtc + utcH * 3600 * 1000;
    const cParts = fmtNYWithMin.formatToParts(new Date(candidateMs));
    const cHour = Number(cParts.find(p => p.type === 'hour')!.value) % 24;
    if (cHour === 18) return Math.floor(candidateMs / 1000);
  }
  // Fallback to EST (UTC-5)
  return Math.floor((startDayUtc + 23 * 3600 * 1000) / 1000);
}

/** Human-readable label for when the market next reopens. */
export function getNextOpenLabel(): string {
  const { day, hour } = getETComponents();

  const holidayCheck = isHolidayToday();
  if (holidayCheck.holiday) {
    const label = holidayCheck.fullClose
      ? `${holidayCheck.name} — closed all day`
      : `${holidayCheck.name} — early close ${holidayCheck.closesAt} CT`;
    if (day === 5) return `${label}, reopens Sun 18:00 ET`;
    return `${label}, reopens today 18:00 ET`;
  }

  // Mon–Thu maintenance (17:00–18:00) or Sunday before 18:00 → reopens same day
  if ((day >= 1 && day <= 4 && hour === 17) || (day === 0 && hour < 18)) {
    return 'reopens today 18:00 ET';
  }
  // Weekend: Friday 17:00+ or Saturday
  return 'reopens Sun 18:00 ET';
}

/**
 * Returns the UTC ms timestamp for the START of the NEXT CME session (18:00 ET),
 * i.e. the session after the one currently active. DST-safe via Intl.
 */
export function getNextSessionStartMs(): number {
  const currentStartMs = getCurrentSessionStartSec() * 1000;
  // Look ~20 hours into the future from the current session start to land in the next calendar day
  const searchMs = currentStartMs + 20 * 3600 * 1000;
  const parts = fmtNYWithMin.formatToParts(new Date(searchMs));
  const get = (type: string) => Number(parts.find(p => p.type === type)!.value);
  const year = get('year'), month = get('month'), day = get('day');
  const dayUtc = Date.UTC(year, month - 1, day);
  for (const utcH of [22, 23]) {
    const candidateMs = dayUtc + utcH * 3600 * 1000;
    const cParts = fmtNYWithMin.formatToParts(new Date(candidateMs));
    const cHour = Number(cParts.find(p => p.type === 'hour')!.value) % 24;
    if (cHour === 18) return candidateMs;
  }
  return currentStartMs + 24 * 3600 * 1000;
}

/* ------------------------------------------------------------------ */
/*  Schedules — one per set of hours, looked up by instrument           */
/* ------------------------------------------------------------------ */

export interface SessionInfo {
  /** 0–1 progress through the current session (open or closed) */
  progress: number;
  /** Short day label for progress bar, e.g. "WED" */
  dayLabel: string;
  /** Start time label, e.g. "18:00" */
  startLabel: string;
  /** End time label, e.g. "17:00" */
  endLabel: string;
  /** Human description, e.g. "It'll close in 3 hours and 12 minutes." */
  countdown: string;
}

export interface MarketSchedule {
  /** Never closes: no countdown, no session bar. */
  alwaysOpen: boolean;
  /** Zone the session times are given in, for the user. */
  timeZoneLabel: string;
  isOpen(): boolean;
  /** Whether it is open at a UTC seconds timestamp. Absent when it never closes. */
  isOpenAt?: (utcSec: number) => boolean;
  getHoliday(): ReturnType<typeof isHolidayToday>;
  getNextOpenLabel(): string;
  getNextCloseLabel(): string;
  getSessionInfo(): SessionInfo;
}

/** What an instrument needs to say for its hours to be known. */
export type MarketRef = Pick<Contract, 'id' | 'marketType' | 'sessions'>;

const DAY_NAMES = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'] as const;

function formatCountdown(totalSec: number, verb: 'close' | 'reopen'): string {
  if (totalSec <= 0) return `It'll ${verb} now.`;
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  const parts: string[] = [];
  if (hrs > 0) parts.push(`${hrs}h`);
  if (mins > 0 || hrs > 0) parts.push(`${mins}m`);
  parts.push(`${secs}s`);
  return `It'll ${verb} in ${parts.join(' ')}.`;
}

/** Session progress info for CME futures. */
function getCmeSessionInfo(): SessionInfo {
  const { day, hour, minute, second } = getETComponents();
  const isOpen = isFuturesMarketOpen();

  if (isOpen) {
    const holidayCheck = isHolidayToday();
    // Early-close holiday: session is shorter
    if (holidayCheck.holiday && !holidayCheck.fullClose) {
      const closeET = ctToET(holidayCheck.closesAt);
      const closeMin = closeET.hour * 60 + closeET.minute;
      const SESSION_LEN_SEC = ((24 * 60 - 18 * 60) + closeMin) * 60;
      const secSinceOpen = hour >= 18
        ? (hour - 18) * 3600 + minute * 60 + second
        : (hour + 6) * 3600 + minute * 60 + second;
      return {
        progress: Math.min(1, secSinceOpen / SESSION_LEN_SEC),
        dayLabel: DAY_NAMES[day],
        startLabel: '18:00',
        endLabel: `${holidayCheck.closesAt} CT`,
        countdown: formatCountdown(SESSION_LEN_SEC - secSinceOpen, 'close'),
      };
    }
    // Normal open session: 18:00 → 17:00 next day = 23 hours = 82800 sec
    const SESSION_LEN_SEC = 82800;
    const secSinceOpen = hour >= 18
      ? (hour - 18) * 3600 + minute * 60 + second
      : (hour + 6) * 3600 + minute * 60 + second;
    return {
      progress: Math.min(1, secSinceOpen / SESSION_LEN_SEC),
      dayLabel: DAY_NAMES[day],
      startLabel: '18:00',
      endLabel: '17:00',
      countdown: formatCountdown(SESSION_LEN_SEC - secSinceOpen, 'close'),
    };
  }

  // Holiday (closed — full-day or past early close)
  const holidayCheck = isHolidayToday();
  if (holidayCheck.holiday) {
    const closeLabel = holidayCheck.fullClose ? 'Closed all day' : `Closed ${holidayCheck.closesAt} CT`;
    const reopenLabel = day === 5 ? 'Sun 18:00' : '18:00';
    const secUntilReopen = day === 5
      ? (24 - hour) * 3600 - minute * 60 - second + (24 + 18) * 3600
      : (18 - hour) * 3600 - minute * 60 - second;
    return {
      progress: Math.min(1, (hour * 3600 + minute * 60 + second) / (24 * 3600)),
      dayLabel: DAY_NAMES[day],
      startLabel: closeLabel,
      endLabel: reopenLabel,
      countdown: formatCountdown(Math.max(0, secUntilReopen), 'reopen'),
    };
  }

  // Weekend: Fri 17:00 → Sun 18:00 = 49 hours = 176400 sec
  if (day === 5 || day === 6 || (day === 0 && hour < 18)) {
    const WEEKEND_LEN_SEC = 176400;
    let secSinceClosed: number;
    if (day === 5) secSinceClosed = (hour - 17) * 3600 + minute * 60 + second;
    else if (day === 6) secSinceClosed = 7 * 3600 + hour * 3600 + minute * 60 + second;
    else secSinceClosed = (7 + 24) * 3600 + hour * 3600 + minute * 60 + second;
    return {
      progress: Math.min(1, secSinceClosed / WEEKEND_LEN_SEC),
      dayLabel: DAY_NAMES[day],
      startLabel: 'Fri 17:00',
      endLabel: 'Sun 18:00',
      countdown: formatCountdown(WEEKEND_LEN_SEC - secSinceClosed, 'reopen'),
    };
  }

  // Daily maintenance: 17:00 → 18:00 = 3600 sec
  const MAINT_LEN_SEC = 3600;
  const secSinceClosed = minute * 60 + second;
  return {
    progress: Math.min(1, secSinceClosed / MAINT_LEN_SEC),
    dayLabel: DAY_NAMES[day],
    startLabel: '17:00',
    endLabel: '18:00',
    countdown: formatCountdown(MAINT_LEN_SEC - secSinceClosed, 'reopen'),
  };
}

/** Human-readable label for when the market next closes (CME). */
function getCmeNextCloseLabel(): string {
  const { day, hour } = getETComponents();
  // Friday: closes at 17:00 (weekend start)
  if (day === 5 && hour < 17) return 'closes today 17:00 ET';
  // Sun–Thu: closes at 17:00 (daily maintenance)
  if (day >= 0 && day <= 4 && hour >= 18) return 'closes today 17:00 ET';
  // Sunday 18:xx — just opened
  if (day === 0 && hour === 18) return 'closes tomorrow 17:00 ET';
  return 'closes today 17:00 ET';
}

const EMPTY_SESSION: SessionInfo = {
  progress: 0, dayLabel: '', startLabel: '', endLabel: '', countdown: '',
};

const NO_HOLIDAY = { holiday: false } as const;

const cmeFuturesSchedule: MarketSchedule = {
  alwaysOpen: false,
  timeZoneLabel: 'ET (New York)',
  isOpen: isFuturesMarketOpen,
  isOpenAt: isTimestampInCMETradingSession,
  getHoliday: isHolidayToday,
  getNextOpenLabel,
  getNextCloseLabel: getCmeNextCloseLabel,
  getSessionInfo: getCmeSessionInfo,
};

const alwaysOpenSchedule: MarketSchedule = {
  alwaysOpen: true,
  timeZoneLabel: '',
  isOpen: () => true,
  getHoliday: () => NO_HOLIDAY,
  getNextOpenLabel: () => '',
  getNextCloseLabel: () => '',
  getSessionInfo: () => EMPTY_SESSION,
};

const SCHEDULES: Record<MarketHoursId, MarketSchedule> = {
  cme: cmeFuturesSchedule,
  always: alwaysOpenSchedule,
};

/* ── Weekly sessions an instrument brings itself (cTrader) ── */

const DAY_SEC = 86_400;
const WEEK_SEC = 7 * DAY_SEC;

const clock = (weekSec: number) => {
  const s = ((weekSec % DAY_SEC) + DAY_SEC) % DAY_SEC;
  return `${String(Math.floor(s / 3600)).padStart(2, '0')}:${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}`;
};
const dayName = (weekSec: number) => DAY_NAMES[(Math.floor(weekSec / DAY_SEC) % 7 + 7) % 7];

function weeklySchedule({ timeZone, intervals }: NonNullable<Contract['sessions']>): MarketSchedule {
  const format = new Intl.DateTimeFormat('en-US', {
    timeZone, hour12: false,
    year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
  });

  /** Seconds since Sunday 00:00 in the sessions' own zone. */
  const weekSecond = (utcMs: number) => {
    const parts = format.formatToParts(new Date(utcMs));
    const get = (t: string) => Number(parts.find((p) => p.type === t)!.value);
    const day = new Date(Date.UTC(get('year'), get('month') - 1, get('day'))).getUTCDay();
    return day * DAY_SEC + (get('hour') % 24) * 3600 + get('minute') * 60 + get('second');
  };

  // Last week, this week and the next, joined where they touch, so a session may cross Sunday
  const spans: [number, number][] = [];
  for (const [from, to] of [-WEEK_SEC, 0, WEEK_SEC]
    .flatMap((shift) => intervals.map(([a, b]): [number, number] => [a + shift, b + shift]))
    .sort((a, b) => a[0] - b[0])) {
    const last = spans[spans.length - 1];
    if (last && from <= last[1]) last[1] = Math.max(last[1], to);
    else spans.push([from, to]);
  }

  const openSpan = (sec: number) => spans.find(([a, b]) => sec >= a && sec < b);
  const nextOpen = (sec: number) => spans.find(([a]) => a > sec)?.[0] ?? sec;
  const isOpenAt = (utcSec: number) => !!openSpan(weekSecond(utcSec * 1000));

  return {
    alwaysOpen: false,
    timeZoneLabel: timeZone,
    isOpen: () => isOpenAt(Date.now() / 1000),
    isOpenAt,
    getHoliday: () => NO_HOLIDAY,
    getNextOpenLabel: () => {
      const at = nextOpen(weekSecond(Date.now()));
      return `reopens ${dayName(at)} ${clock(at)}`;
    },
    getNextCloseLabel: () => {
      const span = openSpan(weekSecond(Date.now()));
      return span ? `closes ${dayName(span[1])} ${clock(span[1])}` : '';
    },
    getSessionInfo: () => {
      const now = weekSecond(Date.now());
      const open = openSpan(now);
      const from = open?.[0] ?? [...spans].reverse().find(([, b]) => b <= now)?.[1] ?? now;
      const to = open?.[1] ?? nextOpen(now);
      return {
        progress: to > from ? Math.min(1, (now - from) / (to - from)) : 0,
        dayLabel: dayName(now),
        startLabel: clock(from),
        endLabel: clock(to),
        countdown: formatCountdown(to - now, open ? 'close' : 'reopen'),
      };
    },
  };
}

// One schedule per distinct set of sessions, so asking again returns the same object
const weeklyCache = new Map<string, MarketSchedule>();

function scheduleOfSessions(sessions: NonNullable<Contract['sessions']>): MarketSchedule | null {
  const key = JSON.stringify(sessions);
  let schedule = weeklyCache.get(key);
  if (!schedule) {
    try {
      schedule = weeklySchedule(sessions);
    } catch {
      return null; // a time zone this browser doesn't know
    }
    weeklyCache.set(key, schedule);
  }
  return schedule;
}

/** The hours an instrument trades. With no instrument: CME futures. */
export function getSchedule(market?: MarketRef | null): MarketSchedule {
  if (!market) return cmeFuturesSchedule;
  const own = market.sessions?.intervals.length ? scheduleOfSessions(market.sessions) : null;
  if (own) return own;
  // Public, demo and backtest coins belong to no broker
  if (isViewOnlyId(market.id) || market.marketType === 'crypto') return alwaysOpenSchedule;
  return SCHEDULES[marketHoursOfContract(market.id)];
}

const statusOf = (schedule: MarketSchedule) => ({
  open: schedule.isOpen(),
  reopenLabel: schedule.getNextOpenLabel(),
  closeLabel: schedule.getNextCloseLabel(),
  session: schedule.getSessionInfo(),
});

/** Reactive hook — re-evaluates every second so components stay in sync. */
export function useMarketStatus(market?: MarketRef | null): ReturnType<typeof statusOf> {
  const schedule = getSchedule(market);
  const [status, setStatus] = useState(() => statusOf(schedule));

  useEffect(() => {
    setStatus(statusOf(schedule));
    if (schedule.alwaysOpen) return;
    const id = setInterval(() => setStatus(statusOf(schedule)), 1000);
    return () => clearInterval(id);
  }, [schedule]);

  return status;
}
