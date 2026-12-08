import type { ReactNode } from 'react';
import { useStore } from '../../store/useStore';
import { HoldButton } from '../shared/HoldButton';
import { useBrokerLink } from '../../hooks/useBrokerLink';

const STACK = 'flex flex-col';
const GAP = 20;

/**
 * Greys out the order entry part of the order panel until trading is enabled by
 * pressing and holding. Anything that manages a position belongs outside it.
 * While the instrument's broker is not connected it stays locked and says why.
 */
export function TradingLock({ children }: { children: ReactNode }) {
  const off = useStore((s) => s.newTradesOff);
  const setOff = useStore((s) => s.setNewTradesOff);
  const blockedAttempts = useStore((s) => s.blockedAttempts);
  const link = useBrokerLink(useStore((s) => s.orderContract));
  const down = link && link.status !== 'connected' ? link : null;
  const locked = off || !!down;

  return (
    <div className={`relative ${STACK}`}>
      <div
        inert={locked}
        className={STACK}
        style={locked ? { gap: GAP, opacity: 0.3, filter: 'grayscale(1)' } : { gap: GAP }}
      >
        {children}
      </div>

      {down && (
        <div className="absolute inset-0 z-20 flex items-center justify-center">
          <div className="text-center text-xs leading-relaxed rounded-lg border border-(--color-border) bg-(--color-popover) p-4">
            <div className="text-(--color-text)">
              {down.status === 'connecting' ? 'Reconnecting…' : `Reconnect ${down.broker.label} to trade.`}
            </div>
            <div className="text-(--color-text-muted)">Open positions and orders stay on {down.broker.label}.</div>
          </div>
        </div>
      )}

      {off && !down && (
        <div className="absolute inset-0 z-20 flex items-center justify-center">
          <span key={blockedAttempts} className={`inline-flex rounded${blockedAttempts ? ' animate-blocked-flash' : ''}`}>
            <HoldButton variant="filled" size="md" onHold={() => setOff(false)} title="Click and hold to enable trading">
              Enable trading
            </HoldButton>
          </span>
        </div>
      )}
    </div>
  );
}
