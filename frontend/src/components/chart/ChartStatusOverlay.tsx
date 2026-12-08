/**
 * What the chart says when it can't show prices: its broker is not connected,
 * is reconnecting, or the history request failed.
 */
import { useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useStore } from '../../store/useStore';
import { connectedBrokers, type BrokerLink } from '../../utils/brokerLink';
import type { Contract } from '../../services/marketDataService';
import { Button } from '../shared/Button';
import { BrokerDownNotice } from '../shared/BrokerDownNotice';
import { InstrumentSearchModal } from '../InstrumentSearchModal';
import { UnpluggedIcon } from '../icons/UnpluggedIcon';
import { Z } from '../../constants/layout';

function Cover({ children }: { children: ReactNode }) {
  return (
    <div className="absolute inset-0 flex items-center justify-center overflow-hidden bg-(--color-panel)/80" style={{ zIndex: Z.HEADER }}>
      {children}
    </div>
  );
}

/** Buttons for the brokers that are connected, each opening symbol search on its list. */
function OtherBrokers({ except, onPick }: { except: string; onPick: (brokerId: string) => void }) {
  const connections = useStore((s) => s.connections);
  const others = connectedBrokers(connections).filter((b) => b.id !== except);
  if (others.length === 0) return null;
  return (
    <div className="flex flex-col items-center gap-2 mt-4">
      <span className="text-xs text-(--color-text-muted)">Or use a connected broker</span>
      <div className="flex flex-wrap justify-center gap-2">
        {others.map((b) => <Button key={b.id} variant="secondary" onClick={() => onPick(b.id)}>{b.label}</Button>)}
      </div>
    </div>
  );
}

export function ChartStatusOverlay({ chartIndex, contract, link, error, loading, onRetry }: {
  /** Missing on the backtest chart, which needs no broker. */
  chartIndex?: number;
  contract: Contract | null;
  link: BrokerLink | null;
  error: string | null;
  loading: boolean;
  onRetry: () => void;
}) {
  const [searchBroker, setSearchBroker] = useState<string | null>(null);

  const search = searchBroker && createPortal(
    <InstrumentSearchModal
      initialBroker={searchBroker}
      onClose={() => setSearchBroker(null)}
      onSelect={(c) => {
        if (chartIndex !== undefined) useStore.getState().setChartContract(chartIndex, c);
        setSearchBroker(null);
      }}
      isActive={(c) => contract?.id === c.id}
    />,
    document.body,
  );

  if (link && link.status !== 'connected') {
    return (
      <>
        <Cover>
          <BrokerDownNotice link={link} hint={`Add your ${link.broker.label} login to see this chart.`}>
            <OtherBrokers except={link.broker.id} onPick={setSearchBroker} />
          </BrokerDownNotice>
        </Cover>
        {search}
      </>
    );
  }

  if (!error || loading) return search || null;
  return (
    <Cover>
      <div className="flex flex-col items-center text-center gap-2 p-4 max-w-md">
        <UnpluggedIcon className="text-(--color-text-medium)" />
        <div className="text-base font-semibold text-(--color-text-bright)">Couldn't load the chart</div>
        <p className="text-xs leading-relaxed text-(--color-text-medium)">The price history request failed.</p>
        <div className="mt-3"><Button variant="filled" onClick={onRetry}>Try again</Button></div>
        <details className="mt-2 text-xs text-(--color-text-muted)">
          <summary className="cursor-pointer">Technical details</summary>
          <div className="mt-1 break-words">{error}</div>
        </details>
      </div>
    </Cover>
  );
}
