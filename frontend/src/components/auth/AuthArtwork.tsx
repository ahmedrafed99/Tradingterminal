import { useMemo } from 'react';
import {
  AUTH_TAGLINE, AUTH_ARTWORK_DRAWN,
  type AuthArtworkVariant, type AuthArtworkDrawn, type AuthArtworkImage,
} from '../../constants/brand';
import { AUTH_IMAGE_SRC } from './authImages';

/**
 * Decorative left panel of the sign-in window — pure SVG/CSS built from design tokens,
 * so there is no external image to load or license.
 */

const VIEW_W = 400;
const VIEW_H = 520;

// ── Aurora: soft blurred colour, no lines ───────────────────────────────────
function Aurora() {
  return (
    <div
      className="absolute inset-0"
      style={{
        background:
          'radial-gradient(70% 50% at 20% 15%, color-mix(in srgb, var(--color-accent) 67%, transparent), transparent 70%),' +
          'radial-gradient(60% 45% at 85% 45%, color-mix(in srgb, #7c4dff 67%, transparent), transparent 70%),' +
          'radial-gradient(70% 50% at 30% 95%, color-mix(in srgb, var(--color-buy) 60%, transparent), transparent 70%),' +
          'radial-gradient(50% 40% at 90% 100%, color-mix(in srgb, var(--color-sell) 33%, transparent), transparent 70%),' +
          'var(--color-bg)',
      }}
    />
  );
}

// ── Contours: topographic rings ─────────────────────────────────────────────
const RING_COUNT = 18;
const RING_STEP = 18;

function ringPoints(i: number): string {
  const r = i * RING_STEP;
  const pts: string[] = [];
  for (let deg = 0; deg <= 360; deg += 6) {
    const rad = (deg * Math.PI) / 180;
    const wobble = Math.sin(rad * 3 + i * 0.35) * (4 + i * 0.9) + Math.cos(rad * 5 - i * 0.2) * (2 + i * 0.5);
    const w = r + wobble;
    pts.push(`${(VIEW_W * 0.62 + Math.cos(rad) * w * 1.1).toFixed(1)},${(VIEW_H * 0.68 + Math.sin(rad) * w * 0.9).toFixed(1)}`);
  }
  return pts.join(' ');
}

function Contours() {
  const rings = useMemo(() => Array.from({ length: RING_COUNT }, (_, i) => ({ i: i + 1, points: ringPoints(i + 1) })), []);
  return (
    <>
      <div
        className="absolute inset-0"
        style={{ background: 'radial-gradient(90% 60% at 30% 10%, color-mix(in srgb, var(--color-accent) 33%, transparent), transparent 70%), var(--color-bg)' }}
      />
      <svg viewBox={`0 0 ${VIEW_W} ${VIEW_H}`} preserveAspectRatio="xMidYMid slice" className="absolute inset-0 h-full w-full" aria-hidden>
        {rings.map(({ i, points }) => (
          <polygon key={i} points={points} fill="none" stroke="var(--color-text-bright)" strokeOpacity={0.12 + i * 0.01} strokeWidth="1" />
        ))}
      </svg>
    </>
  );
}

// ── Market grid: dot grid with glowing points ───────────────────────────────
const DOT_GAP = 22;
const GLOW_POINTS: ReadonlyArray<readonly [number, number, string]> = [
  [90, 350, 'var(--color-buy)'],
  [290, 300, 'var(--color-accent)'],
  [200, 430, '#7c4dff'],
  [330, 420, 'var(--color-sell)'],
  [120, 470, 'var(--color-accent)'],
];

function MarketGrid() {
  const dots = useMemo(() => {
    const out: Array<{ x: number; y: number; o: number }> = [];
    for (let x = 14; x < VIEW_W; x += DOT_GAP) {
      for (let y = 170; y < VIEW_H; y += DOT_GAP) {
        const dist = Math.hypot(x - VIEW_W / 2, y - VIEW_H * 0.8) / 320;
        out.push({ x, y, o: Math.max(0.05, 0.5 - dist * 0.5) });
      }
    }
    return out;
  }, []);
  return (
    <>
      <div
        className="absolute inset-0"
        style={{ background: 'radial-gradient(80% 50% at 50% 100%, color-mix(in srgb, var(--color-buy) 27%, transparent), transparent 70%), var(--color-bg)' }}
      />
      <svg viewBox={`0 0 ${VIEW_W} ${VIEW_H}`} preserveAspectRatio="xMidYMid slice" className="absolute inset-0 h-full w-full" aria-hidden>
        {dots.map(({ x, y, o }) => (
          <circle key={`${x}-${y}`} cx={x} cy={y} r="1.5" fill="var(--color-text-bright)" fillOpacity={o} />
        ))}
        {GLOW_POINTS.map(([x, y, color]) => (
          <g key={`${x}-${y}`}>
            <circle cx={x} cy={y} r="18" fill={color} fillOpacity="0.18" />
            <circle cx={x} cy={y} r="4.5" fill={color} />
          </g>
        ))}
      </svg>
    </>
  );
}

// ── Photo: AI-generated image with a dark fade so the tagline stays readable ─
function Photo({ image }: { image: AuthArtworkImage }) {
  return (
    <>
      <img src={AUTH_IMAGE_SRC[image]} alt="" className="absolute inset-0 h-full w-full object-cover" draggable={false} />
      <div
        className="absolute inset-0"
        style={{ background: 'linear-gradient(to bottom, rgba(10,12,20,0.7) 0%, rgba(10,12,20,0.25) 38%, transparent 60%)' }}
      />
    </>
  );
}

const DRAWN: Record<AuthArtworkDrawn, () => React.JSX.Element> = {
  aurora: Aurora,
  contours: Contours,
  grid: MarketGrid,
};

function isDrawn(variant: AuthArtworkVariant): variant is AuthArtworkDrawn {
  return (AUTH_ARTWORK_DRAWN as readonly string[]).includes(variant);
}

export function AuthArtwork({ variant }: { variant: AuthArtworkVariant }) {
  return (
    <div className="relative h-full w-full overflow-hidden" style={{ borderRadius: 'inherit' }}>
      {isDrawn(variant) ? (() => { const Art = DRAWN[variant]; return <Art />; })() : <Photo image={variant} />}
      <div
        className="absolute left-0 right-0 text-(--color-text-bright) font-semibold"
        style={{ top: 56, padding: '0 40px', fontSize: 34, lineHeight: 1.15, letterSpacing: '-0.02em' }}
      >
        {AUTH_TAGLINE.map((line) => (
          <div key={line}>{line}</div>
        ))}
      </div>
    </div>
  );
}
