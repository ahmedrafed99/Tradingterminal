import { describe, it, expect, vi, afterEach } from 'vitest';
import { getSchedule } from '../utils/marketHours';
import { BROKERS } from '../constants/brokers';

const DAY = 86_400;
/** A forex-style week: Sunday 22:00 UTC to Friday 22:00 UTC. */
const FOREX = { id: 'CT.1.1', marketType: 'crypto' as const, sessions: { timeZone: 'UTC', intervals: [[22 * 3600, 5 * DAY + 22 * 3600]] as [number, number][] } };

function at(iso: string) {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(iso));
}

afterEach(() => { vi.useRealTimers(); });

describe('market schedules', () => {
  it("follows an instrument's own weekly sessions", () => {
    const schedule = getSchedule(FOREX);
    at('2027-01-13T12:00:00Z'); // Wednesday
    expect(schedule.isOpen()).toBe(true);
    expect(schedule.getNextCloseLabel()).toBe('closes FRI 22:00');
    at('2027-01-16T12:00:00Z'); // Saturday
    expect(schedule.isOpen()).toBe(false);
    expect(schedule.getNextOpenLabel()).toBe('reopens SUN 22:00');
    expect(getSchedule({ ...FOREX })).toBe(schedule);
  });

  it('joins a session that runs over the end of the week', () => {
    const schedule = getSchedule({ ...FOREX, sessions: { timeZone: 'UTC', intervals: [[0, 3600], [6 * DAY, 7 * DAY]] } });
    at('2027-01-16T23:00:00Z'); // Saturday night
    expect(schedule.getNextCloseLabel()).toBe('closes SUN 01:00');
  });

  it("takes each broker's hours from the broker list", () => {
    at('2027-01-16T12:00:00Z'); // Saturday
    for (const broker of BROKERS) {
      const schedule = getSchedule({ id: `${broker.contractPrefix ?? 'CON.F.US.'}X` });
      expect(schedule.isOpen(), broker.id).toBe(broker.marketHours === 'always');
    }
    expect(getSchedule({ id: 'pub:binance:BTC' }).alwaysOpen).toBe(true);
  });
});
