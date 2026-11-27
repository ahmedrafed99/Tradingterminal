// ---------------------------------------------------------------------------
// Multi-chart layouts
//
// Every layout is a split tree: a leaf is one chart, a split lays its children
// out in a row (side by side) or a column (stacked). Chart indices are assigned
// to leaves in depth-first order, so chart 0 is always the first leaf.
// Everything else (picker icons, pane rectangles, draggable dividers) is
// derived from these trees — add a layout by adding one line to LAYOUT_GROUPS.
// ---------------------------------------------------------------------------

export type SplitDir = 'row' | 'col';
export type LayoutNode = { kind: 'leaf' } | { kind: 'split'; dir: SplitDir; children: LayoutNode[] };

export interface ChartLayoutDef {
  /** Stable id (serialized tree) — persisted in settings. */
  id: string;
  /** Number of charts (leaves). */
  count: number;
  tree: LayoutNode;
}

/** Max charts any layout can hold — sizes the per-chart state array. */
export const MAX_CHARTS = 16;

// -- Tree builders -----------------------------------------------------------
const L: LayoutNode = { kind: 'leaf' };
const row = (...children: LayoutNode[]): LayoutNode => ({ kind: 'split', dir: 'row', children });
const col = (...children: LayoutNode[]): LayoutNode => ({ kind: 'split', dir: 'col', children });
const leaves = (n: number): LayoutNode[] => Array.from({ length: n }, () => L);
/** n charts side by side. */
const cols = (n: number) => row(...leaves(n));
/** n charts stacked. */
const rows = (n: number) => col(...leaves(n));
/** Grid of `r` rows, each holding `c` charts (rows resize independently). */
const grid = (c: number, r: number) => col(...Array.from({ length: r }, () => cols(c)));
/** Grid of `c` columns, each holding `r` charts (columns resize independently). */
const gridCols = (c: number, r: number) => row(...Array.from({ length: c }, () => rows(r)));

function serialize(n: LayoutNode): string {
  return n.kind === 'leaf' ? 'L' : `${n.dir === 'row' ? 'R' : 'C'}(${n.children.map(serialize).join(',')})`;
}

function countLeaves(n: LayoutNode): number {
  return n.kind === 'leaf' ? 1 : n.children.reduce((sum, c) => sum + countLeaves(c), 0);
}

function def(tree: LayoutNode): ChartLayoutDef {
  return { id: serialize(tree), count: countLeaves(tree), tree };
}

// -- Catalog, grouped by chart count (picker rows) ---------------------------
export const LAYOUT_GROUPS: { count: number; layouts: ChartLayoutDef[] }[] = [
  [L],
  [cols(2), rows(2)],
  [cols(3), rows(3), row(L, rows(2)), row(rows(2), L), col(L, cols(2)), col(cols(2), L)],
  [
    grid(2, 2), cols(4), rows(4),
    row(L, rows(3)), row(rows(3), L), col(L, cols(3)), col(cols(3), L),
    row(L, L, rows(2)), row(rows(2), L, L), col(L, L, cols(2)),
  ],
  [
    col(cols(3), cols(2)), col(cols(2), cols(3)), cols(5), rows(5),
    row(L, rows(4)), row(rows(4), L), col(L, cols(4)), col(cols(4), L),
    row(L, grid(2, 2)), row(grid(2, 2), L),
  ],
  [grid(3, 2), gridCols(3, 2), cols(6), rows(6), row(L, grid(2, 2), L), col(cols(3), L, cols(2))],
  [col(cols(4), cols(3)), cols(7), row(L, grid(3, 2))],
  [grid(4, 2), gridCols(4, 2), cols(8), rows(8)],
  [grid(3, 3), col(cols(5), cols(4)), cols(9), rows(9)],
  [grid(5, 2), cols(10), rows(10)],
  [grid(4, 3), gridCols(4, 3), grid(6, 2)],
  [grid(7, 2)],
  [grid(4, 4), grid(8, 2)],
].map((trees) => {
  const layouts = trees.map(def);
  return { count: layouts[0].count, layouts };
});

const LAYOUT_BY_ID = new Map(LAYOUT_GROUPS.flatMap((g) => g.layouts).map((l) => [l.id, l]));

export const SINGLE_LAYOUT_ID = serialize(L);
/** Side-by-side pair — the old "dual chart" mode, used when migrating saved settings. */
export const DUAL_LAYOUT_ID = serialize(cols(2));

export function getLayout(id: string | null | undefined): ChartLayoutDef {
  return (id && LAYOUT_BY_ID.get(id)) || LAYOUT_BY_ID.get(SINGLE_LAYOUT_ID)!;
}

// -- Geometry ----------------------------------------------------------------

/** Rectangle in fractions (0–1) of the chart area. */
export interface FracRect { x: number; y: number; w: number; h: number }

/** A draggable divider between children `index` and `index + 1` of the split at `path`. */
export interface LayoutDivider {
  path: string;
  index: number;
  dir: SplitDir;
  /** Rectangle of the parent split (for converting mouse position → sizes). */
  parent: FracRect;
  /** Position of the boundary along the split axis (fraction of the whole area). */
  at: number;
}

/** Split sizes, keyed by node path ('' = root, '0.1' = second child of first child). */
export type SplitSizes = Record<string, number[]>;

/** Smallest share any child of a split can be dragged down to. */
export const MIN_SPLIT_FRACTION = 0.08;

function sizesFor(sizes: SplitSizes | undefined, path: string, n: number): number[] {
  const saved = sizes?.[path];
  if (saved && saved.length === n && saved.every((v) => v > 0)) {
    const total = saved.reduce((a, b) => a + b, 0);
    return saved.map((v) => v / total);
  }
  return Array.from({ length: n }, () => 1 / n);
}

/** Resolves a layout into chart rectangles (index = chart index) and dividers. */
export function computeLayoutGeometry(layout: ChartLayoutDef, sizes: SplitSizes | undefined) {
  const panes: FracRect[] = [];
  const dividers: LayoutDivider[] = [];

  function walk(node: LayoutNode, rect: FracRect, path: string) {
    if (node.kind === 'leaf') {
      panes.push(rect);
      return;
    }
    const fractions = sizesFor(sizes, path, node.children.length);
    let offset = 0;
    node.children.forEach((child, i) => {
      const f = fractions[i];
      const childRect = node.dir === 'row'
        ? { x: rect.x + offset * rect.w, y: rect.y, w: f * rect.w, h: rect.h }
        : { x: rect.x, y: rect.y + offset * rect.h, w: rect.w, h: f * rect.h };
      walk(child, childRect, path === '' ? String(i) : `${path}.${i}`);
      offset += f;
      if (i < node.children.length - 1) {
        dividers.push({
          path, index: i, dir: node.dir, parent: rect,
          at: node.dir === 'row' ? rect.x + offset * rect.w : rect.y + offset * rect.h,
        });
      }
    });
  }

  walk(layout.tree, { x: 0, y: 0, w: 1, h: 1 }, '');
  return { panes, dividers };
}

/** Current sizes of one split (normalized), for drag math. */
export function getSplitSizes(layout: ChartLayoutDef, sizes: SplitSizes | undefined, path: string): number[] {
  let node: LayoutNode = layout.tree;
  if (path !== '') {
    for (const part of path.split('.')) {
      if (node.kind !== 'split') break;
      node = node.children[Number(part)];
    }
  }
  return node.kind === 'split' ? sizesFor(sizes, path, node.children.length) : [1];
}
