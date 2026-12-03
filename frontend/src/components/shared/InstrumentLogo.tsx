import type { ReactNode } from 'react';
import type { Contract } from '../../services/marketDataService';
import { coinLogoUrl } from '../../constants/viewOnly';
import type { BadgeStyle, EnergyKind } from '../../constants/instrumentLogos';
import { instrumentLogoSpec, monogram, type InstrumentLogoSpec } from '../../utils/instrumentLogo';
import { isCTraderId } from '../../utils/ctrader';
import { SymbolLogo } from './SymbolLogo';

// Round country flags (circle-flags, MIT). Emitted as files, so only the ones shown are downloaded.
const FLAGS = import.meta.glob<string>('../../../node_modules/circle-flags/flags/??.svg', {
  eager: true, query: '?url&no-inline', import: 'default',
});
const flagUrl = (code: string): string | null => FLAGS[`../../../node_modules/circle-flags/flags/${code}.svg`] ?? null;

/** Diameters of a pair's circles, relative to the logo: the right-hand symbol (back) is the larger. */
const FRONT_SCALE = 0.64;
const BACK_SCALE = 0.78;

/** Separates overlapping circles. */
const RING = '0 0 0 1.5px var(--color-surface)';

function Disc({ size, from, to, ink, children }: { size: number; from: string; to: string; ink?: string; children: ReactNode }) {
  return (
    <span
      className="inline-flex items-center justify-center font-bold leading-none"
      style={{ width: size, height: size, borderRadius: '50%', flexShrink: 0, color: ink ?? '#ffffff', background: `linear-gradient(160deg, ${from}, ${to})` }}
    >
      {children}
    </span>
  );
}

function Badge({ badge, size }: { badge: BadgeStyle; size: number }) {
  return (
    <Disc size={size} from={badge.from} to={badge.to} ink={badge.ink}>
      <span style={{ fontSize: size * (badge.text.length > 2 ? 0.4 : 0.46) }}>{badge.text}</span>
    </Disc>
  );
}

/** Below this size a badge fills the logo on its own — a flag behind it is only noise. */
const MIN_FLAGGED_SIZE = 18;

function FlaggedBadge({ badge, flag, size }: { badge: BadgeStyle; flag: string; size: number }) {
  if (size < MIN_FLAGGED_SIZE) return <Badge badge={badge} size={size} />;
  return <Stacked size={size} front={(s) => <Badge badge={badge} size={s} />} back={(s) => <Flag code={flag} size={s} />} />;
}

function EnergyGlyph({ kind, size }: { kind: EnergyKind; size: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden>
      {kind === 'oil'
        ? <path d="M12 2.5c3.6 4.6 6.5 8.2 6.5 11.9a6.5 6.5 0 0 1-13 0C5.5 10.7 8.4 7.1 12 2.5z" />
        : <path d="M13.2 2.5c.4 3.6-1.4 5-3.2 7-1.6 1.8-3.5 3.6-3.5 6.2a5.8 5.8 0 0 0 11.6 0c0-2.2-1-3.9-2.2-5.2-.2 1.5-.9 2.5-2 2.9.9-3.4.4-7.8-.7-10.9z" />}
    </svg>
  );
}

/** Two circles on one square: `front` (the instrument) lower left, over `back` (what it's priced in) upper right. */
function Stacked({ size, front, back }: {
  size: number;
  front: (s: number) => ReactNode;
  back: (s: number) => ReactNode;
}) {
  return (
    <span className="relative inline-block" style={{ width: size, height: size, flexShrink: 0 }}>
      <span className="absolute top-0 right-0 flex">{back(Math.round(size * BACK_SCALE))}</span>
      <span className="absolute bottom-0 left-0 flex rounded-full" style={{ boxShadow: RING }}>{front(Math.round(size * FRONT_SCALE))}</span>
    </span>
  );
}

function Flag({ code, size }: { code: string; size: number }) {
  return <SymbolLogo src={flagUrl(code)} label={code} size={size} />;
}

function Generated({ spec, name, size }: { spec: InstrumentLogoSpec; name: string; size: number }) {
  switch (spec.kind) {
    case 'forex':
      return <Stacked size={size} front={(s) => <Flag code={spec.base} size={s} />} back={(s) => <Flag code={spec.quote} size={s} />} />;
    case 'metal':
      return <FlaggedBadge badge={spec.badge} flag={spec.quoteFlag} size={size} />;
    case 'index':
      return <FlaggedBadge badge={spec.badge} flag={spec.flag} size={size} />;
    case 'energy':
      return <Disc size={size} from={spec.from} to={spec.to}><EnergyGlyph kind={spec.energy} size={size * 0.6} /></Disc>;
    case 'crypto':
      // The coin's official logo; our monogram if there is none
      return <SymbolLogo src={coinLogoUrl(spec.base)} label={spec.base} size={size} fallback={<Generated spec={monogram(name)} name={name} size={size} />} />;
    case 'monogram':
      return (
        <Disc size={size} from={`hsl(${spec.hue} 52% 50%)`} to={`hsl(${spec.hue} 58% 30%)`}>
          <span style={{ fontSize: size * 0.38 }}>{spec.text}</span>
        </Disc>
      );
  }
}

/** The logo of any instrument: coin logo for exchange listings, flags or a drawn badge for broker symbols. */
export function InstrumentLogo({ contract, size = 28 }: { contract: Contract; size?: number }) {
  if (!isCTraderId(contract.id)) {
    return <SymbolLogo src={coinLogoUrl(contract.base)} label={contract.base ?? contract.name} size={size} />;
  }
  return (
    <span className="inline-flex" role="img" aria-label={contract.name} style={{ flexShrink: 0 }}>
      <Generated spec={instrumentLogoSpec(contract.name)} name={contract.name} size={size} />
    </span>
  );
}
