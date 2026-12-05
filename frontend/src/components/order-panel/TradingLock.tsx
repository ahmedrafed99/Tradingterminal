import type { ReactNode } from 'react';
import { useStore } from '../../store/useStore';
import { HoldButton } from '../shared/HoldButton';

const STACK = 'flex flex-col';
const GAP = 20;

/**
 * Greys out the order entry part of the order panel until trading is enabled by
 * pressing and holding. Anything that manages a position belongs outside it.
 */
export function TradingLock({ children }: { children: ReactNode }) {
  const off = useStore((s) => s.newTradesOff);
  const setOff = useStore((s) => s.setNewTradesOff);
  const blockedAttempts = useStore((s) => s.blockedAttempts);

  return (
    <div className={`relative ${STACK}`}>
      <div
        inert={off}
        className={STACK}
        style={off ? { gap: GAP, opacity: 0.3, filter: 'grayscale(1)' } : { gap: GAP }}
      >
        {children}
      </div>

      {off && (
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
