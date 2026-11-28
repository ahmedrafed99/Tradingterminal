// ---------------------------------------------------------------------------
// Clock timezones — the zones the toolbar clock can show, and their UTC offsets.
// ---------------------------------------------------------------------------

export interface ClockTimezone {
  /** IANA zone id ('UTC' for plain UTC). */
  id: string;
  /** Short name shown next to the time. */
  label: string;
}

export const DEFAULT_CLOCK_TIMEZONE = 'America/New_York';

/** Sorted west → east. */
export const CLOCK_TIMEZONES: ClockTimezone[] = [
  { id: 'Pacific/Honolulu',     label: 'Honolulu' },
  { id: 'America/Anchorage',    label: 'Anchorage' },
  { id: 'America/Los_Angeles',  label: 'Los Angeles' },
  { id: 'America/Denver',       label: 'Denver' },
  { id: 'America/Chicago',      label: 'Chicago' },
  { id: 'America/New_York',     label: 'New York' },
  { id: 'America/Toronto',      label: 'Toronto' },
  { id: 'America/Sao_Paulo',    label: 'São Paulo' },
  { id: 'UTC',                  label: 'UTC' },
  { id: 'Europe/London',        label: 'London' },
  { id: 'Europe/Paris',         label: 'Paris' },
  { id: 'Europe/Berlin',        label: 'Frankfurt' },
  { id: 'Europe/Zurich',        label: 'Zurich' },
  { id: 'Africa/Johannesburg',  label: 'Johannesburg' },
  { id: 'Europe/Istanbul',      label: 'Istanbul' },
  { id: 'Europe/Moscow',        label: 'Moscow' },
  { id: 'Asia/Riyadh',          label: 'Riyadh' },
  { id: 'Asia/Dubai',           label: 'Dubai' },
  { id: 'Asia/Karachi',         label: 'Karachi' },
  { id: 'Asia/Kolkata',         label: 'Mumbai' },
  { id: 'Asia/Bangkok',         label: 'Bangkok' },
  { id: 'Asia/Singapore',       label: 'Singapore' },
  { id: 'Asia/Hong_Kong',       label: 'Hong Kong' },
  { id: 'Asia/Shanghai',        label: 'Shanghai' },
  { id: 'Asia/Tokyo',           label: 'Tokyo' },
  { id: 'Australia/Sydney',     label: 'Sydney' },
  { id: 'Pacific/Auckland',     label: 'Auckland' },
];

/** The browser's own zone, offered as "Local" when it isn't already in the list. */
export function getLocalTimezoneId(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

export function getClockTimezone(id: string): ClockTimezone {
  const known = CLOCK_TIMEZONES.find((z) => z.id === id);
  if (known) return known;
  if (id === getLocalTimezoneId()) return { id, label: 'Local' };
  return CLOCK_TIMEZONES.find((z) => z.id === DEFAULT_CLOCK_TIMEZONE)!;
}

/** Current UTC offset of a zone, e.g. "UTC-5", "UTC+5:30", "UTC". */
export function formatUtcOffset(timeZone: string, at: Date = new Date()): string {
  try {
    const part = new Intl.DateTimeFormat('en-US', { timeZone, timeZoneName: 'shortOffset' })
      .formatToParts(at)
      .find((p) => p.type === 'timeZoneName')?.value ?? 'GMT';
    // "GMT", "GMT-5", "GMT+5:30" → "UTC…"
    return part.replace('GMT', 'UTC');
  } catch {
    return 'UTC';
  }
}

/** Zone name shown next to the time, e.g. "New York (UTC-5)" or "UTC". */
export function formatClockZone(zone: ClockTimezone, at: Date = new Date()): string {
  return zone.id === 'UTC' ? 'UTC' : `${zone.label} (${formatUtcOffset(zone.id, at)})`;
}

/** "HH:MM:SS" in the given zone (24h). */
export function formatClockTime(timeZone: string, at: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-US', {
    timeZone, hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  }).format(at);
}
