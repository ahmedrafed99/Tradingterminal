import { useState } from 'react';
import { useStore } from '../../store/useStore';
import { Button } from '../shared/Button';
import { OrdersTab } from './OrdersTab';
import { PositionsTab } from './PositionsTab';
import { TradesTab } from './TradesTab';
import { ConditionsTab } from './ConditionsTab';
import { StrategiesTab } from './StrategiesTab';
import { StatsPopover } from '../stats/StatsPopover';
import { useIsAdmin } from '../../hooks/useIsAdmin';
import { useMissingBroker } from '../../hooks/useMissingBroker';
import { useAwaitingBroker } from '../../hooks/useShellLayout';
import { BrokerDownNotice } from '../shared/BrokerDownNotice';

export function BottomPanel() {
  const savedTab = useStore((s) => s.bottomPanelTab);
  const setTab = useStore((s) => s.setBottomPanelTab);
  const openOrders = useStore((s) => s.openOrders);
  const positions = useStore((s) => s.positions);
  const activeAccountId = useStore((s) => s.activeAccountId);
  const sessionTrades = useStore((s) => s.sessionTrades);
  const conditions = useStore((s) => s.conditions);
  const isAdmin = useIsAdmin();
  const missingBroker = useMissingBroker();
  const awaitingBroker = useAwaitingBroker();
  const allAccounts = useStore((s) => s.positionsAccountFilter === 'all');
  // Right end of the tab bar, where the open tab puts its filters and actions
  const [toolbarSlot, setToolbarSlot] = useState<HTMLDivElement | null>(null);
  // Strategies is admin-only; anyone else lands on Orders
  const tab = savedTab === 'strategies' && !isAdmin ? 'orders' : savedTab;

  // Tabs about the selected account; "all accounts" positions don't depend on it
  const needsLogin = !!missingBroker && (tab === 'orders' || tab === 'trades' || tab === 'stats' || (tab === 'positions' && !allAccounts));

  const positionsCount = positions.filter(
    (p) => p.size > 0 && p.accountId === activeAccountId,
  ).length;

  return (
    <div className="flex flex-col h-full bg-(--color-panel)">
      {/* Tab bar */}
      <div className="flex items-center h-10 shrink-0 pr-4 gap-6" style={{ marginLeft: 16 }}>
        <Button variant="tab" active={tab === 'orders'} onClick={() => setTab('orders')}>
          Orders{openOrders.length > 0 && <span className="text-(--color-text-muted)">({openOrders.length})</span>}
        </Button>
        <Button variant="tab" active={tab === 'positions'} onClick={() => setTab('positions')}>
          Positions{positionsCount > 0 && <span className="text-(--color-text-muted)">({positionsCount})</span>}
        </Button>
        <Button variant="tab" active={tab === 'trades'} onClick={() => setTab('trades')}>
          Trades{sessionTrades.filter((t) => t.profitAndLoss != null && !t.voided).length > 0 && <span className="text-(--color-text-muted)">({sessionTrades.filter((t) => t.profitAndLoss != null && !t.voided).length})</span>}
        </Button>
        <Button variant="tab" active={tab === 'conditions'} onClick={() => setTab('conditions')}>
          Conditions{conditions.filter((c) => c.status === 'armed').length > 0 && <span className="text-(--color-text-muted)">({conditions.filter((c) => c.status === 'armed').length})</span>}
        </Button>
        <Button variant="tab" active={tab === 'stats'} onClick={() => setTab(tab === 'stats' ? 'trades' : 'stats')}>
          Stats
        </Button>
        {isAdmin && (
          <Button variant="tab" active={tab === 'strategies'} onClick={() => setTab('strategies')}>
            Strategies
          </Button>
        )}
        <div ref={setToolbarSlot} className="ml-auto flex items-center gap-2" />
      </div>

      {/* Content */}
      <div className={`flex-1 min-h-0 overflow-auto border-t border-(--color-border) scrollbar-thin ${awaitingBroker ? 'invisible' : ''}`}>
        {needsLogin && (
          <BrokerDownNotice link={missingBroker!} hint={`Add your ${missingBroker!.broker.label} login to see your orders, positions and trades.`} />
        )}
        {!needsLogin && tab === 'orders' && <OrdersTab />}
        {!needsLogin && tab === 'positions' && <PositionsTab toolbarSlot={toolbarSlot} />}
        {!needsLogin && (tab === 'trades' || tab === 'stats') && <TradesTab />}
        {/* Keep ConditionsTab mounted (SSE connection alive) but hidden when inactive */}
        <div className={tab === 'conditions' ? undefined : 'hidden'}>
          <ConditionsTab />
        </div>
        {/* Keep StrategiesTab mounted (SSE connection alive) but hidden when inactive */}
        {isAdmin && (
          <div className={tab === 'strategies' ? undefined : 'hidden'}>
            <StrategiesTab />
          </div>
        )}
      </div>

      {/* Stats popover */}
      {tab === 'stats' && (
        <StatsPopover onClose={() => setTab('trades')} />
      )}
    </div>
  );
}
