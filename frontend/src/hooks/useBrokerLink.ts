import { useShallow } from 'zustand/react/shallow';
import { useStore } from '../store/useStore';
import { brokerLink, type BrokerLink } from '../utils/brokerLink';
import type { Contract } from '../services/marketDataService';
import { IS_DEMO } from '../adapters/demo/index';

/** The broker connection behind an instrument; null when none is needed. */
export function useBrokerLink(contract: Contract | null | undefined): BrokerLink | null {
  const link = useStore(useShallow((s) => brokerLink(s.connections, contract) ?? { broker: undefined }));
  if (IS_DEMO || !link.broker) return null;
  return link as BrokerLink;
}
