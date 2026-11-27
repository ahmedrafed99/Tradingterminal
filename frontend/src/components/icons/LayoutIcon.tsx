import { computeLayoutGeometry, type ChartLayoutDef } from '../../constants/chartLayouts';

const W = 20;
const H = 16;
const PAD = 0.75;

/**
 * Chart-layout glyph drawn from the layout's split tree: an outer frame plus one line per divider.
 * Uses equal split sizes so every layout keeps a recognizable shape.
 */
export function LayoutIcon({ layout, size = 20, className }: { layout: ChartLayoutDef; size?: number; className?: string }) {
  const { dividers } = computeLayoutGeometry(layout, undefined);
  const iw = W - PAD * 2;
  const ih = H - PAD * 2;
  const px = (f: number) => PAD + f * iw;
  const py = (f: number) => PAD + f * ih;
  return (
    <svg
      width={size}
      height={(size * H) / W}
      viewBox={`0 0 ${W} ${H}`}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.1}
      className={className}
    >
      <rect x={PAD} y={PAD} width={iw} height={ih} rx={1.5} />
      {dividers.map((d) => (d.dir === 'row'
        ? <line key={`${d.path}:${d.index}`} x1={px(d.at)} y1={py(d.parent.y)} x2={px(d.at)} y2={py(d.parent.y + d.parent.h)} />
        : <line key={`${d.path}:${d.index}`} x1={px(d.parent.x)} y1={py(d.at)} x2={px(d.parent.x + d.parent.w)} y2={py(d.at)} />
      ))}
    </svg>
  );
}
