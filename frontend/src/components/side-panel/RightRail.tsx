import { useStore } from '../../store/useStore';
import { Button } from '../shared/Button';
import { WatchlistIcon } from '../icons/WatchlistIcon';
import { AlarmClockIcon } from '../icons/AlarmClockIcon';
import { AnalysesIcon } from '../icons/AnalysesIcon';
import { OrderIcon } from '../icons/OrderIcon';
import { useTradingAvailable } from '../../hooks/useTradingAvailable';
import { useAlertsAvailable } from '../../hooks/useAlertsAvailable';
import { useShellPart } from '../../hooks/useShellLayout';
import { SELECTED_COLOR } from '../../constants/styles';

export const RAIL_WIDTH = 44;

/** Static rail on the far right — always visible; its buttons toggle the side panels to its left. */
export function RightRail() {
  const orderOpen = useStore((s) => s.orderPanelOpen);
  const setOrderOpen = useStore((s) => s.setOrderPanelOpen);
  const tradingAvailable = useTradingAvailable();
  const watchlistOpen = useStore((s) => s.watchlistOpen);
  const setWatchlistOpen = useStore((s) => s.setWatchlistOpen);
  const alertsOpen = useStore((s) => s.alertsPanelOpen);
  const setAlertsOpen = useStore((s) => s.setAlertsPanelOpen);
  const alertsAvailable = useShellPart('alerts', useAlertsAvailable());
  const analysesOpen = useStore((s) => s.analysesPanelOpen);
  const setAnalysesOpen = useStore((s) => s.setAnalysesPanelOpen);

  const items = [
    ...(tradingAvailable
      ? [{ id: 'order', title: 'Order panel', open: orderOpen, toggle: () => setOrderOpen(!orderOpen), icon: <OrderIcon /> }]
      : []),
    { id: 'watchlist', title: 'Watchlist', open: watchlistOpen, toggle: () => setWatchlistOpen(!watchlistOpen), icon: <WatchlistIcon /> },
    ...(alertsAvailable
      ? [{ id: 'alerts', title: 'Alerts', open: alertsOpen, toggle: () => setAlertsOpen(!alertsOpen), icon: <AlarmClockIcon size={19} /> }]
      : []),
    { id: 'analyses', title: 'Analyses', open: analysesOpen, toggle: () => setAnalysesOpen(!analysesOpen), icon: <AnalysesIcon /> },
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
          aria-pressed={it.open}
          // Inline so it beats the ghost variant's own background and text classes
          style={{ padding: 8, border: 'none', ...(it.open && { background: 'var(--color-hover-row)', color: SELECTED_COLOR }) }}
        >
          {it.icon}
        </Button>
      ))}
    </aside>
  );
}
