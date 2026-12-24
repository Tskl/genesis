import type { RainChange } from '../sim/world';
import { FONT, INK } from '../render/palette';

export interface RainMarks {
  changes: readonly RainChange[];
  /** False on the reference chart, where the rain only moved in the other valley. */
  applied: boolean;
}

/** Vertical lines at the same ticks on both charts: solid where the rain moved, dashed where not. */
export function drawRainMarks(
  ctx: CanvasRenderingContext2D,
  marks: RainMarks,
  px: (tick: number) => number,
  area: { left: number; right: number; bottom: number },
): void {
  ctx.font = `12px ${FONT}`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.strokeStyle = ctx.fillStyle = INK;
  ctx.lineWidth = 1.2;
  let labelEnd = -Infinity;
  for (const change of marks.changes) {
    const x = px(change.tick);
    if (x < area.left) continue;
    ctx.setLineDash(marks.applied ? [] : [3, 4]);
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, area.bottom);
    ctx.stroke();
    const label = marks.applied ? `rain ${change.destination}` : 'no change here';
    const size = ctx.measureText(label).width;
    const start = x + 5 + size > area.right ? x - 5 - size : x + 5;
    if (start <= labelEnd) continue;
    ctx.fillText(label, start, 11);
    labelEnd = start + size + 6;
  }
  ctx.setLineDash([]);
}
