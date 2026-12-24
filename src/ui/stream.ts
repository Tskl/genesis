import { DEFAULT_CONFIG as config } from '../sim/config';
import type { World } from '../sim/world';
import { FONT, INK, familyStyle } from '../render/palette';
import { familyName } from '../names';
import { countByFamily, type Story } from '../story';
import { fitCanvas } from './dom';
import { drawTimeAxis, type ChartScale } from './history';
import { drawRainMarks, type RainMarks } from './marks';

const total = (counts: Map<number, number>): number => {
  let sum = 0;
  for (const n of counts.values()) sum += n;
  return sum;
};

/**
 * Families over time: one band per founder, as thick as its living descendants are many.
 * Returns a function that finds the founder of the band under a point.
 */
export function drawStream(
  canvas: HTMLCanvasElement,
  story: Story,
  world: World,
  scale: ChartScale,
  marks: RainMarks,
  selected: number | null,
): (x: number, y: number) => number | null {
  const fitted = fitCanvas(canvas);
  if (!fitted) return () => null;
  const { ctx, width, height } = fitted;
  const perSecond = config.ticksPerSecond;
  const bottom = height - 18;
  const { from, to } = scale;
  const px = (tick: number): number => ((tick - from) / (to - from)) * width;
  const unit = (bottom - 18) / scale.peak;

  // About one column per three pixels, on fixed ticks so the shape does not shimmer.
  const stride = Math.max(1, Math.ceil(story.samples.length / (width / 3)));
  const columns = [
    ...story.samples.filter((s) => s.tick < world.tick && (s.tick / perSecond) % stride === 0),
    { tick: world.tick, counts: countByFamily(world) },
  ];
  const founders = [...new Set(columns.flatMap((s) => [...s.counts.keys()]))].sort((a, b) => a - b);

  const edges = columns.map((s) => (bottom + 14 - total(s.counts) * unit) / 2);
  const labels: { founderId: number; y: number }[] = [];
  ctx.lineJoin = 'round';
  for (const founderId of founders) {
    const tops = edges.slice();
    columns.forEach((s, i) => { edges[i] += (s.counts.get(founderId) ?? 0) * unit; });
    ctx.beginPath();
    columns.forEach((s, i) => ctx.lineTo(px(s.tick), tops[i]));
    for (let i = columns.length - 1; i >= 0; i--) ctx.lineTo(px(columns[i].tick), edges[i]);
    ctx.closePath();
    ctx.globalAlpha = selected === null || selected === founderId ? 1 : 0.55;
    ctx.fillStyle = familyStyle(founderId).body;
    ctx.fill();
    ctx.strokeStyle = selected === founderId ? INK : '#fff';
    ctx.lineWidth = selected === founderId ? 1.2 : 0.3;
    ctx.stroke();
    const end = columns.length - 1;
    const size = edges[end] - tops[end];
    if (size >= 14) labels.push({ founderId, y: (edges[end] + tops[end]) / 2 });
  }
  ctx.globalAlpha = 1;

  ctx.textBaseline = 'middle';
  ctx.textAlign = 'right';
  for (const { founderId, y } of labels) {
    ctx.font = `13px ${FONT}`;
    const x = px(columns.at(-1)!.tick) - 7;
    if (ctx.measureText(familyName(founderId)).width > x - 4) continue;
    ctx.fillStyle = selected === null || selected === founderId ? familyStyle(founderId).text : INK;
    ctx.fillText(familyName(founderId), x, y);
  }

  drawRainMarks(ctx, marks, px, { left: 0, right: width, bottom });
  drawTimeAxis(ctx, from, to, 0, width, height);

  return (x, y) => {
    const tick = from + (x / width) * (to - from);
    if (columns.length === 0 || tick > columns.at(-1)!.tick) return null;
    const column = columns.findLast((s) => s.tick <= tick) ?? columns[0];
    let edge = (bottom + 14 - total(column.counts) * unit) / 2;
    if (y < edge) return null;
    for (const founderId of founders) {
      edge += (column.counts.get(founderId) ?? 0) * unit;
      if (y < edge) return founderId;
    }
    return null;
  };
}
