import { LineStyle as LwcLineStyle } from 'lightweight-charts';
import type { LineStyle } from '../../../types/drawing';

/**
 * Shared line-style vocabulary for everything drawn on the chart (drawings and
 * indicator lines): the style list, its SVG dash for previews, and the chart
 * library's equivalent. Thickness choices: STROKE_WIDTH_OPTIONS (types/drawing).
 */
export const LINE_STYLE_DEFS: { style: LineStyle; label: string; dasharray?: string; linecap?: string }[] = [
  { style: 'solid',  label: 'Solid' },
  { style: 'dashed', label: 'Dashed', dasharray: '6 4' },
  { style: 'dotted', label: 'Dotted', dasharray: '1.5 3', linecap: 'round' },
];

/** SVG dash for a line of the given thickness (dashes grow with the line, so thick dashed lines still read as dashed). */
export function lineDashArray(style: LineStyle, width: number): string | undefined {
  if (style === 'dashed') return `${width * 4} ${width * 3}`;
  if (style === 'dotted') return `${width * 1.2} ${width * 2.5}`;
  return undefined;
}

/** Same style in the chart library's terms (series lines, price lines). */
export const LINE_STYLE_TO_LWC: Record<LineStyle, LwcLineStyle> = {
  solid: LwcLineStyle.Solid,
  dashed: LwcLineStyle.Dashed,
  dotted: LwcLineStyle.Dotted,
};
