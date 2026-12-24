import { DEFAULT_CONFIG as config } from '../sim/config';
import type { Census, World } from '../sim/world';
import { FONT, INK, MUTED, PLACE_COLORS } from '../render/palette';
import { fitCanvas } from './dom';
import { drawRainMarks, type RainMarks } from './marks';

const LINES = [
  { key: 'west', color: PLACE_COLORS.west, dash: [] as number[], width: 1.7 },
  { key: 'river', color: PLACE_COLORS.river, dash: [2, 3], width: 1.7 },
  { key: 'east', color: PLACE_COLORS.east, dash: [7, 3], width: 1.7 },
  { key: 'alive', color: INK, dash: [] as number[], width: 2.4 },
] as const;

/** One scale for every chart on show, so two valleys can be read against each other. */
export interface ChartScale {
  from: number;
  to: number;
  /** Highest living count the chart must hold. */
  peak: number;
}

export function chartScale(worlds: World[]): ChartScale {
  const { history, tick } = worlds[0];
  const from = history[0]?.tick ?? 0;
  const peak = Math.max(...worlds.flatMap((w) => [w.creatures.length, ...w.history.map((s) => s.alive)]));
  return { from, to: Math.max(from + 60 * config.ticksPerSecond, tick), peak };
}

/** Living creatures over time, in total and by place. Ends at the current tick, not the last sample. */
export function drawHistory(
  canvas: HTMLCanvasElement,
  world: World,
  { from, to, peak }: ChartScale,
  marks: RainMarks,
): void {
  const fitted = fitCanvas(canvas);
  if (!fitted) return;
  const { ctx, width, height } = fitted;

  const latest: Census & { tick: number } = { tick: world.tick, ...world.census() };
  const points = [...world.history.filter((s) => s.tick < world.tick), latest];
  const left = 28;
  const right = width - 40;
  const top = 18;
  const bottom = height - 18;
  const ceiling = Math.max(50, Math.ceil(peak / 50) * 50);
  const px = (tick: number): number => left + ((tick - from) / (to - from)) * (right - left);
  const py = (count: number): number => bottom - (count / ceiling) * (bottom - top);

  ctx.font = `12px ${FONT}`;
  ctx.lineWidth = 1;
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  ctx.strokeStyle = '#dedccf';
  ctx.fillStyle = MUTED;
  for (let count = 0; count <= ceiling; count += ceiling > 100 ? 100 : 50) {
    ctx.beginPath();
    ctx.moveTo(left, py(count));
    ctx.lineTo(right, py(count));
    ctx.stroke();
    ctx.fillText(String(count), left - 6, py(count));
  }
  drawTimeAxis(ctx, from, to, left, right, height);
  drawRainMarks(ctx, marks, px, { left, right, bottom });

  ctx.lineJoin = 'round';
  for (const line of LINES) {
    ctx.strokeStyle = line.color;
    ctx.lineWidth = line.width;
    ctx.setLineDash(line.dash);
    ctx.beginPath();
    for (const point of points) ctx.lineTo(px(point.tick), py(point[line.key]));
    ctx.stroke();
  }
  ctx.setLineDash([]);

  // Name each line at its end. Labels are pushed apart, then kept above the axis.
  const labels = [...LINES]
    .sort((a, b) => latest[b.key] - latest[a.key])
    .map((line) => ({ line, y: py(latest[line.key]) }));
  labels.forEach((label, i) => { if (i > 0) label.y = Math.max(label.y, labels[i - 1].y + 13); });
  labels.at(-1)!.y = Math.min(labels.at(-1)!.y, bottom);
  for (let i = labels.length - 2; i >= 0; i--) labels[i].y = Math.min(labels[i].y, labels[i + 1].y - 13);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  for (const { line, y } of labels) {
    ctx.fillStyle = line.color;
    ctx.fillText(line.key, px(latest.tick) + 6, y);
  }
}

export function drawTimeAxis(
  ctx: CanvasRenderingContext2D, from: number, to: number, left: number, right: number, height: number,
): void {
  ctx.font = `12px ${FONT}`;
  ctx.fillStyle = MUTED;
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
  ctx.fillText(`${Math.round(from / config.ticksPerSecond)} s`, left, height - 3);
  ctx.textAlign = 'right';
  ctx.fillText(`${Math.round(to / config.ticksPerSecond)} s`, right, height - 3);
}
