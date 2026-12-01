import type { LineStyle } from '../../../types/drawing';
import { lineDashArray } from './lineStyleDefs';

/**
 * Short horizontal line showing a thickness + style (drawing toolbar, indicator
 * colour buttons, line pickers). Colour defaults to the text colour.
 */
export function LinePreview({ width, style, color = 'currentColor', length = 22 }: {
  width: number;
  style: LineStyle;
  color?: string;
  length?: number;
}) {
  const h = width + 6;
  return (
    <svg width={length} height={h} viewBox={`0 0 ${length} ${h}`} style={{ display: 'block', flexShrink: 0 }}>
      <line x1={0} y1={h / 2} x2={length} y2={h / 2} stroke={color} strokeWidth={width}
        strokeDasharray={lineDashArray(style, width)} strokeLinecap={style === 'dotted' ? 'round' : 'butt'} />
    </svg>
  );
}
