import { useStore } from '../../store/useStore';
import { Button } from '../shared/Button';
import { WatchlistIcon } from '../icons/WatchlistIcon';
import { AlarmClockIcon } from '../icons/AlarmClockIcon';
import { useAlertsAvailable } from '../../hooks/useAlertsAvailable';

export const RAIL_WIDTH = 44;

/** Static rail on the far right — always visible; its buttons toggle the side panels to its left. */
export function RightRail() {
  const watchlistOpen = useStore((s) => s.watchlistOpen);
  const setWatchlistOpen = useStore((s) => s.setWatchlistOpen);
  const alertsOpen = useStore((s) => s.alertsPanelOpen);
  const setAlertsOpen = useStore((s) => s.setAlertsPanelOpen);
  const alertsAvailable = useAlertsAvailable();

  const items = [
    { id: 'watchlist', title: 'Watchlist', open: watchlistOpen, toggle: () => setWatchlistOpen(!watchlistOpen), icon: <WatchlistIcon /> },
    ...(alertsAvailable
      ? [{ id: 'alerts', title: 'Alerts', open: alertsOpen, toggle: () => setAlertsOpen(!alertsOpen), icon: <AlarmClockIcon size={19} /> }]
      : []),
  ];

  return (
    <aside
      className="flex-shrink-0 flex flex-col items-center bg-(--color-panel) border-l border-(--color-border)"
      style={{ width: RAIL_WIDTH, paddingTop: 8, gap: 4 }}
    >
      {items.map((it) => (
        <Button
          key={it.id}
          variant="ghost"
          onClick={it.toggle}
          title={it.title}
          className={it.open ? 'bg-(--color-hover-row) text-(--color-text)' : ''}
          style={{ padding: 8, border: 'none' }}
        >
          {it.icon}
        </Button>
      ))}
    </aside>
  );
}
