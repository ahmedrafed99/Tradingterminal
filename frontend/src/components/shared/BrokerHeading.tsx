import type { BrokerInfo } from '../../constants/brokers';
import { SymbolLogo } from './SymbolLogo';

/** Exchange logo and name above its group of connections or accounts. */
export function BrokerHeading({ broker, size = 18, className = '', style }: {
  broker: BrokerInfo;
  size?: number;
  className?: string;
  style?: React.CSSProperties;
}) {
  return (
    <div className={`flex items-center ${className}`} style={{ gap: 8, ...style }}>
      <SymbolLogo src={broker.logo} label={broker.label} size={size} round={false} />
      <span className="font-semibold text-(--color-text-bright)">{broker.label}</span>
    </div>
  );
}
