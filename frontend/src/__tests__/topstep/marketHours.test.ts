/** TopstepX (CME futures) opening hours: every way of asking must give the same answer. */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { isFuturesMarketOpen, isTimestampInCMETradingSession, setHolidays } from '../../utils/marketHours';

/** [New York time (winter, UTC-5), open?] — Sunday 2027-01-10 to Sunday 2027-01-17. */
const WEEK: [string, boolean][] = [
  ['2027-01-10T17:59', false], // Sunday, before the week opens
  ['2027-01-10T18:00', true],
  ['2027-01-11T16:59', true],
  ['2027-01-11T17:00', false], // daily break
  ['2027-01-11T17:59', false],
  ['2027-01-11T18:00', true],
  ['2027-01-14T17:30', false],
  ['2027-01-15T16:59', true],
  ['2027-01-15T17:00', false], // Friday close
  ['2027-01-15T18:30', false],
  ['2027-01-16T12:00', false], // Saturday
  ['2027-01-17T12:00', false],
];

const at = (ny: string) => new Date(`${ny}:00-05:00`);

function openNow(ny: string): boolean {
  vi.useFakeTimers();
  vi.setSystemTime(at(ny));
  return isFuturesMarketOpen();
}

afterEach(() => {
  vi.useRealTimers();
  setHolidays([]);
});

describe('TopstepX market hours', () => {
  it.each(WEEK)('%s New York → open: %s', (ny, open) => {
    expect(openNow(ny)).toBe(open);
    expect(isTimestampInCMETradingSession(at(ny).getTime() / 1000)).toBe(open);
  });

  it('is closed all day on a full holiday, and from the early close on a short one', () => {
    setHolidays([
      { date: '2027-01-12', name: 'Full', closesAt: 'closed', fullClose: true },
      { date: '2027-01-13', name: 'Short', closesAt: '12:00', fullClose: false }, // 13:00 New York
    ]);
    for (const [ny, open] of [
      ['2027-01-12T10:00', false], ['2027-01-13T12:59', true], ['2027-01-13T13:00', false],
    ] as [string, boolean][]) {
      expect(openNow(ny), ny).toBe(open);
      expect(isTimestampInCMETradingSession(at(ny).getTime() / 1000), ny).toBe(open);
    }
  });
});
