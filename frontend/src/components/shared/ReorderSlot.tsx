/** Where a dragged item would land next to the one under the pointer. */
export interface InsertPoint {
  id: string;
  after: boolean;
}

/**
 * Wraps one item of a drag-to-reorder list: reports whether the pointer is over its top or
 * bottom half, and draws a line there. `active` = something that can land here is being dragged;
 * otherwise drag events pass through to whatever is around it.
 */
export function ReorderSlot({ id, active, insert, onInsert, onDrop, children, className = '', ...rest }: {
  id: string;
  active: boolean;
  insert: InsertPoint | null;
  onInsert: (point: InsertPoint | null) => void;
  onDrop: (point: InsertPoint) => void;
} & Omit<React.HTMLAttributes<HTMLDivElement>, 'onDrop' | 'onDragOver' | 'onDragLeave'>) {
  const here = active && insert?.id === id ? insert : null;

  function pointOf(e: React.DragEvent): InsertPoint {
    const r = e.currentTarget.getBoundingClientRect();
    return { id, after: e.clientY > r.top + r.height / 2 };
  }

  return (
    <div
      {...rest}
      className={`relative ${className}`}
      onDragOver={(e) => {
        if (!active) return;
        e.preventDefault();
        e.stopPropagation();
        e.dataTransfer.dropEffect = 'move';
        const p = pointOf(e);
        if (insert?.id !== p.id || insert.after !== p.after) onInsert(p);
      }}
      onDragLeave={(e) => {
        if (here && !e.currentTarget.contains(e.relatedTarget as Node | null)) onInsert(null);
      }}
      onDrop={(e) => {
        if (!active) return;
        e.preventDefault();
        e.stopPropagation();
        onDrop(pointOf(e));
      }}
    >
      {children}
      {here && (
        <span
          className="absolute left-2 right-2 rounded-full bg-(--color-text) pointer-events-none"
          style={{ height: 2, [here.after ? 'bottom' : 'top']: -1 }}
        />
      )}
    </div>
  );
}
