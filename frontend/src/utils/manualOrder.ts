/** Hand-made ordering of lists (drag to reorder): a saved array of ids, applied over a default order. */

/** Items listed in `order` come first, in that order; the rest keep their incoming order after them. */
export function sortByOrder<T extends { id: string }>(items: T[], order: string[]): T[] {
  const rank = new Map(order.map((id, i) => [id, i]));
  return [...items].sort((a, b) => (rank.get(a.id) ?? order.length) - (rank.get(b.id) ?? order.length));
}

/** `ids` with `moved` taken out and put back right before / after `target`. */
export function moveInOrder(ids: string[], moved: string[], target: string, after: boolean): string[] {
  if (moved.includes(target)) return ids;
  const rest = ids.filter((id) => !moved.includes(id));
  const at = rest.indexOf(target) + (after ? 1 : 0);
  return [...rest.slice(0, at), ...ids.filter((id) => moved.includes(id)), ...rest.slice(at)];
}

/**
 * New saved order after a move within one list. Ids of other lists already in the saved order
 * are kept (the two lists share one array).
 */
export function mergeOrder(saved: string[], list: string[]): string[] {
  const inList = new Set(list);
  return [...saved.filter((id) => !inList.has(id)), ...list];
}
