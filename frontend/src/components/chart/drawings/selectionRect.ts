import { PreviewPaneView } from './rendererUtils';

/** Dashed multi-select rectangle shown during Ctrl+drag (CSS pixel coords). */
export function selectionRectPreview(x1: number, y1: number, x2: number, y2: number): PreviewPaneView {
  return new PreviewPaneView((target) => {
    target.useMediaCoordinateSpace(({ context: ctx }) => {
      const left = Math.min(x1, x2);
      const top = Math.min(y1, y2);
      const width = Math.abs(x2 - x1);
      const height = Math.abs(y2 - y1);
      if (width < 1 && height < 1) return;

      ctx.fillStyle = 'rgba(41, 98, 255, 0.08)';
      ctx.fillRect(left, top, width, height);

      ctx.strokeStyle = 'rgba(41, 98, 255, 0.6)';
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 3]);
      ctx.strokeRect(left, top, width, height);
      ctx.setLineDash([]);
    });
  });
}
