import type { DayPnl } from '../../utils/tradeStats';
import { pnlColor, hexToRgba } from './statsHelpers';
import { COLOR_HEAT_GREEN, COLOR_HEAT_RED } from '../../constants/colors';
import { currencySymbol } from '../../utils/money';

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri'];

function cellBg(net: number, maxAbs: number): string {
  if (net === 0 || maxAbs === 0) return 'transparent';
  const ratio = Math.min(Math.abs(net) / maxAbs, 1);
  const intensity = Math.sqrt(ratio) * 0.18 + 0.05;
  return net > 0
    ? hexToRgba(COLOR_HEAT_GREEN, intensity)
    : hexToRgba(COLOR_HEAT_RED, intensity);
}

export function StatsCalendarGrid({ dailyData, onDayClick }: { dailyData: DayPnl[]; onDayClick?: (date: string) => void }) {
  if (dailyData.length === 0) {
    return (
      <div style={{ padding: '32px 0', textAlign: 'center', fontSize: 13, color: 'var(--color-text-dim)' }}>
        No trading days in this period
      </div>
    );
  }

  const byWeekDay = new Map<string, Map<number, DayPnl>>();
  const maxAbs = Math.max(...dailyData.map((d) => Math.abs(d.net)), 1);

  for (const d of dailyData) {
    const dt = new Date(d.date + 'T12:00:00');
    const day = dt.getDay();
    const mondayOffset = day === 0 ? 1 : 1 - day; // Sunday → next Monday (same trading week)
    const monday = new Date(dt);
    monday.setDate(monday.getDate() + mondayOffset);
    const weekKey = monday.toISOString().slice(0, 10);

    if (!byWeekDay.has(weekKey)) byWeekDay.set(weekKey, new Map());
    byWeekDay.get(weekKey)!.set(d.dayOfWeek, d);
  }

  const weeks = [...byWeekDay.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  const gridCols = `80px repeat(6, 1fr) 100px`;

  return (
    <div style={{ borderRadius: 8, overflow: 'hidden', border: '1px solid var(--color-border)' }}>
        {/* Header */}
        <div
          className="grid"
          style={{
            gridTemplateColumns: gridCols,
            borderBottom: '1px solid var(--color-border)',
            background: 'var(--color-popover)',
          }}
        >
          <div style={{ padding: '12px 14px', fontSize: 13, color: 'var(--color-text-dim)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
            Week
          </div>
          {WEEKDAYS.map((d) => (
            <div
              key={d}
              className="text-center"
              style={{ padding: '12px 0', fontSize: 13, color: 'var(--color-text-dim)', textTransform: 'uppercase', letterSpacing: '0.05em', borderLeft: '1px solid var(--color-border)' }}
            >
              {d}
            </div>
          ))}
          <div
            className="text-center"
            style={{ padding: '12px 0', fontSize: 13, color: 'var(--color-text-dim)', textTransform: 'uppercase', letterSpacing: '0.05em', borderLeft: '1px solid var(--color-border)' }}
          >
            Total
          </div>
        </div>

        {/* Rows */}
        {weeks.map(([weekKey, days], idx) => {
          const weekTotal = [...days.values()].reduce((s, d) => s + d.net, 0);
          const weekLabel = weekKey.slice(5);
          const isLast = idx === weeks.length - 1;

          return (
            <div
              key={weekKey}
              className="grid"
              style={{
                gridTemplateColumns: gridCols,
                borderBottom: isLast ? 'none' : '1px solid var(--color-border)',
              }}
            >
              <div
                className="flex items-center"
                style={{ padding: '0 14px', fontSize: 13, color: 'var(--color-text-muted)', fontFeatureSettings: '"tnum"' }}
              >
                {weekLabel}
              </div>

              {[0, 1, 2, 3, 4, 5].map((dow) => {
                const dayData = days.get(dow);
                return (
                  <div
                    key={dow}
                    className={`text-center transition-colors${dayData ? ' stats-day-cell' : ''}`}
                    title={dayData ? `${dayData.date} · ${dayData.tradeCount} ${dayData.tradeCount === 1 ? 'trade' : 'trades'} · Net: ${dayData.net > 0 ? '+' : dayData.net < 0 ? '-' : ''}${currencySymbol()}${Math.abs(dayData.net).toFixed(2)}` : undefined}
                    onClick={dayData && onDayClick ? () => onDayClick(dayData.date) : undefined}
                    style={{
                      padding: '22px 10px',
                      background: dayData ? cellBg(dayData.net, maxAbs) : 'transparent',
                      borderLeft: '1px solid var(--color-border)',
                      cursor: dayData && onDayClick ? 'pointer' : undefined,
                      ['--cell-accent' as string]: dayData ? hexToRgba(dayData.net > 0 ? COLOR_HEAT_GREEN : COLOR_HEAT_RED, 0.7) : undefined,
                    }}
                  >
                    {dayData ? (
                      <>
                        <div
                          className=""
                          style={{ fontSize: 20, color: pnlColor(dayData.net), fontFeatureSettings: '"tnum"', lineHeight: 1.2 }}
                        >
                          {dayData.net > 0 ? '+' : dayData.net < 0 ? '-' : ''}${Math.abs(dayData.net).toFixed(2)}
                        </div>
                        <div style={{ fontSize: 12, color: 'var(--color-text-muted)', marginTop: 4 }}>
                          {dayData.tradeCount} {dayData.tradeCount === 1 ? 'trade' : 'trades'}
                        </div>
                      </>
                    ) : (
                      <div style={{ fontSize: 13, color: 'var(--color-text-dim)' }}>—</div>
                    )}
                  </div>
                );
              })}

              <div
                className="flex flex-col items-center justify-start"
                style={{
                  padding: '22px 10px',
                  borderLeft: '1px solid var(--color-border)',
                }}
              >
                <div
                  style={{ fontSize: 20, color: pnlColor(weekTotal), fontFeatureSettings: '"tnum"' }}
                >
                  {weekTotal > 0 ? '+' : weekTotal < 0 ? '-' : ''}${Math.abs(weekTotal).toFixed(2)}
                </div>
              </div>
            </div>
          );
        })}
    </div>
  );
}
