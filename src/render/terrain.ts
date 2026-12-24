import { DEFAULT_CONFIG as config } from '../sim/config';
import { createStream, type Rng } from '../sim/rng';
import { riverCenter } from '../sim/river';
import type { Land } from './land';

type Ctx = CanvasRenderingContext2D;
const { width: W, height: H } = config.world;
const TAU = Math.PI * 2;
/** Pixels per world unit in the cached layers. */
const DETAIL = 2;

interface Tuft { x: number; y: number; size: number; lean: number; tone: number; needs: number }

/** Everything that never moves, painted once per seed and shared by both valleys. */
export interface Terrain {
  ground: HTMLCanvasElement;
  /** River and reeds, drawn over the plants. */
  water: HTMLCanvasElement;
  tufts: Tuft[];
}

export function paintTerrain(seed: number): Terrain {
  const rng = createStream(seed, 'visuals');
  const ground = createLayer();
  paintSoil(ground.ctx, rng);
  paintRelief(ground.ctx, rng);
  const water = createLayer();
  paintRiver(water.ctx);
  paintReeds(water.ctx, rng);
  return { ground: ground.canvas, water: water.canvas, tufts: scatterTufts(rng) };
}

export function createLayer(): { canvas: HTMLCanvasElement; ctx: Ctx } {
  const canvas = document.createElement('canvas');
  canvas.width = W * DETAIL;
  canvas.height = H * DETAIL;
  const ctx = canvas.getContext('2d')!;
  ctx.scale(DETAIL, DETAIL);
  return { canvas, ctx };
}

/** Low hills lit from the upper left, faint enough to stay behind everything that moves. */
function paintRelief(ctx: Ctx, rng: Rng): void {
  const hills = Array.from({ length: 26 }, () => ({
    x: rng.range(-60, W + 60), y: rng.range(-60, H + 60),
    reach: rng.range(70, 200), rise: rng.range(-0.7, 1),
  }));
  const cell = 4;
  const cols = W / cell;
  const rows = H / cell;
  const image = new ImageData(cols, rows);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      // Slope along the light, summed over smooth round hills.
      let slope = 0;
      for (const { x, y, reach, rise } of hills) {
        const dx = (c * cell - x) / reach;
        const dy = (r * cell - y) / reach;
        const d2 = dx * dx + dy * dy;
        if (d2 < 9) slope += rise * (dx + dy) * Math.exp(-d2);
      }
      const shade = Math.max(-1, Math.min(1, slope));
      const color = shade > 0 ? [92, 70, 32] : [255, 250, 226];
      image.data.set([...color, Math.abs(shade) * (shade > 0 ? 40 : 66)], (r * cols + c) * 4);
    }
  }
  const small = document.createElement('canvas');
  small.width = cols;
  small.height = rows;
  small.getContext('2d')!.putImageData(image, 0, 0);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(small, 0, 0, W, H);
}

const GREENS = ['#7d8f4a', '#5f7a3a', '#94a05a'];

/** Grows each tuft once its patch of land is green enough for it. */
export function paintPlants(ctx: Ctx, tufts: readonly Tuft[], land: Land): void {
  ctx.clearRect(0, 0, W, H);
  const strokes = GREENS.map(() => new Path2D());
  const shadows = new Path2D();
  for (const t of tufts) {
    const grown = Math.min(1, (land.lushAt(t.x, t.y) - t.needs) * 4);
    if (grown <= 0) continue;
    const path = strokes[t.tone];
    const h = t.size * (0.45 + 0.55 * grown);
    shadows.moveTo(t.x + 4.5, t.y + 0.6);
    shadows.ellipse(t.x + 1.2, t.y + 0.6, 3.3, 1.1, 0, 0, TAU);
    for (let blade = -1; blade <= 1; blade++) {
      path.moveTo(t.x + blade * 1.1, t.y);
      path.quadraticCurveTo(t.x + blade * 1.3, t.y - h * 0.6, t.x + blade * 2.6 + t.lean, t.y - h);
    }
  }
  ctx.fillStyle = 'rgb(84 66 30 / 0.22)';
  ctx.fill(shadows);
  ctx.lineCap = 'round';
  ctx.lineWidth = 1;
  GREENS.forEach((color, i) => {
    ctx.strokeStyle = color;
    ctx.stroke(strokes[i]);
  });
}

const toBank = (x: number, y: number): number =>
  Math.abs(x - riverCenter(config, y)) - config.river.halfWidth;

/** Loose groups with open ground between them, so movement stays easy to follow. */
function scatterTufts(rng: Rng): Tuft[] {
  const tufts: Tuft[] = [];
  for (let group = 0; group < 330; group++) {
    const cx = rng.next() * W;
    const cy = rng.next() * H;
    const spread = rng.range(8, 30);
    const needs = rng.range(0.08, 0.75);
    const count = 3 + Math.floor(rng.next() * 7);
    for (let i = 0; i < count; i++) {
      const angle = rng.next() * TAU;
      const reach = Math.sqrt(rng.next()) * spread;
      const x = cx + Math.cos(angle) * reach;
      const y = cy + Math.sin(angle) * reach * 0.7;
      const tuft = {
        x, y, size: rng.range(3.5, 7.5), lean: rng.range(-1.6, 1.6),
        tone: Math.floor(rng.next() * GREENS.length), needs: needs + rng.range(-0.06, 0.12),
      };
      if (toBank(x, y) > 6 && x > 2 && x < W - 2 && y > 6 && y < H) tufts.push(tuft);
    }
  }
  return tufts.sort((a, b) => a.y - b.y);
}

/** Warm ground with faint broad patches, short scratches and a few flat stones. */
function paintSoil(ctx: Ctx, rng: Rng): void {
  ctx.fillStyle = '#e3d3a8';
  ctx.fillRect(0, 0, W, H);
  for (let i = 0; i < 46; i++) {
    const x = rng.next() * W;
    const y = rng.next() * H;
    ctx.fillStyle = rng.next() < 0.5 ? 'rgb(206 184 134 / 0.1)' : 'rgb(242 230 198 / 0.14)';
    blot(ctx, rng, x, y, rng.range(24, 85));
  }
  ctx.lineCap = 'round';
  for (let i = 0; i < 1500; i++) {
    const x = rng.next() * W;
    const y = rng.next() * H;
    ctx.strokeStyle = rng.next() < 0.6 ? 'rgb(160 134 86 / 0.3)' : 'rgb(255 248 224 / 0.5)';
    ctx.lineWidth = rng.range(0.5, 1);
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + rng.range(1, 5), y + rng.range(-0.7, 0.7));
    ctx.stroke();
  }
  for (let i = 0; i < 34; i++) {
    const cx = rng.next() * W;
    const cy = rng.next() * H;
    const count = 1 + Math.floor(rng.next() * 3);
    for (let j = 0; j < count; j++) {
      const x = cx + rng.range(-9, 9);
      const y = cy + rng.range(-5, 5);
      const size = rng.range(1.8, 4);
      if (toBank(x, y) < 5) continue;
      ctx.fillStyle = 'rgb(120 100 66 / 0.35)';
      blot(ctx, rng, x + 0.7, y + 0.9, size);
      ctx.fillStyle = rng.next() < 0.5 ? '#a49d8b' : '#b7ae98';
      blot(ctx, rng, x, y, size);
    }
  }
}

/** An irregular, slightly flattened shape. */
function blot(ctx: Ctx, rng: Rng, x: number, y: number, radius: number): void {
  const corners = 9;
  const points = Array.from({ length: corners }, (_, i) => {
    const angle = (i / corners) * TAU;
    const r = radius * rng.range(0.72, 1.1);
    return [x + Math.cos(angle) * r, y + Math.sin(angle) * r * 0.7];
  });
  const mid = (i: number): [number, number] => {
    const [a, b] = [points[i % corners], points[(i + 1) % corners]];
    return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  };
  ctx.beginPath();
  ctx.moveTo(...mid(corners - 1));
  points.forEach((p, i) => ctx.quadraticCurveTo(p[0], p[1], ...mid(i)));
  ctx.fill();
}

/** Adds a closed river shape whose edges sit `half` units either side of the center. */
function riverPath(ctx: Ctx, half: number, drift = 0): void {
  const wander = (y: number, side: number): number => Math.sin(y / 27 + side * 2) * drift;
  ctx.beginPath();
  for (let y = -6; y <= H + 6; y += 4) ctx.lineTo(riverCenter(config, y) - half + wander(y, 1), y);
  for (let y = H + 6; y >= -6; y -= 4) ctx.lineTo(riverCenter(config, y) + half + wander(y, 2), y);
  ctx.closePath();
}

/** The outline is exactly where creatures slow down. Only the depth bands inside it wander. */
function paintRiver(ctx: Ctx): void {
  const half = config.river.halfWidth;
  riverPath(ctx, half + 5, 1.5);
  ctx.fillStyle = '#cdb888';
  ctx.fill();
  for (const [inset, drift, color] of [
    [0, 0, '#a9ccc4'],
    [11, 2, '#8abab5'],
    [26, 4, '#6fa6a6'],
  ] as const) {
    riverPath(ctx, half - inset, drift);
    ctx.fillStyle = color;
    ctx.fill();
  }
  // The upper left bank throws a narrow shadow on the water, and the far bank catches light.
  ctx.save();
  riverPath(ctx, half);
  ctx.clip();
  for (const [side, color] of [[-1, 'rgb(24 62 66 / 0.2)'], [1, 'rgb(244 252 246 / 0.3)']] as const) {
    ctx.strokeStyle = color;
    ctx.lineWidth = 7;
    ctx.beginPath();
    for (let y = -6; y <= H + 6; y += 4) ctx.lineTo(riverCenter(config, y) + side * half, y);
    ctx.stroke();
  }
  ctx.restore();
  riverPath(ctx, half);
  ctx.strokeStyle = 'rgb(52 96 96 / 0.55)';
  ctx.lineWidth = 0.9;
  ctx.stroke();
}

function paintReeds(ctx: Ctx, rng: Rng): void {
  ctx.lineCap = 'round';
  for (let clump = 0; clump < 26; clump++) {
    const y = rng.next() * (H + 10);
    const side = rng.next() < 0.5 ? -1 : 1;
    const stems = 4 + Math.floor(rng.next() * 5);
    for (let i = 0; i < stems; i++) {
      const foot = y + rng.range(-8, 8);
      const x = riverCenter(config, foot) + side * (config.river.halfWidth + rng.range(-4, 5));
      const h = rng.range(8, 16);
      const lean = rng.range(-2, 2);
      ctx.strokeStyle = rng.next() < 0.5 ? '#5a6a35' : '#71803f';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x, foot);
      ctx.quadraticCurveTo(x + lean * 0.2, foot - h * 0.6, x + lean, foot - h);
      ctx.stroke();
      if (rng.next() < 0.6) continue;
      ctx.strokeStyle = '#5b4630';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(x + lean, foot - h);
      ctx.lineTo(x + lean * 1.15, foot - h - 3.5);
      ctx.stroke();
    }
  }
}
