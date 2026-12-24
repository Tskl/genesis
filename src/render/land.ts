import { DEFAULT_CONFIG as config } from '../sim/config';
import type { World } from '../sim/world';

const CELL = 30;
const COLS = config.world.width / CELL;
const ROWS = config.world.height / CELL;
const REACH = 45;
const FADE_SECONDS = 20;
const UPDATE_TICKS = 10;

/**
 * How green the land is. It follows fruit that is there now or grew there in the last twenty
 * seconds or so, never the rain setting itself. Creatures cannot sense it.
 */
export class Land {
  /** Changes whenever the values do, so a picture of them can be cached. */
  version = 0;
  private grown = new Float32Array(COLS * ROWS);
  private present = new Float32Array(COLS * ROWS);
  private lastFruitId = 0;

  reset(world: World): void {
    this.present = countFruit(world);
    this.grown = this.present.slice();
    this.lastFruitId = world.food.at(-1)?.id ?? 0;
    this.version++;
  }

  copyFrom(other: Land): void {
    this.grown = other.grown.slice();
    this.present = other.present.slice();
    this.lastFruitId = other.lastFruitId;
    this.version++;
  }

  noteTick(world: World): void {
    // Food is in ID order, so new fruit sits at the end.
    for (let i = world.food.length - 1; i >= 0 && world.food[i].id > this.lastFruitId; i--) {
      spread(this.grown, world.food[i].x, world.food[i].y);
    }
    this.lastFruitId = Math.max(this.lastFruitId, world.food.at(-1)?.id ?? 0);
    if (world.tick % UPDATE_TICKS !== 0) return;
    const fade = Math.exp(-UPDATE_TICKS / (config.ticksPerSecond * FADE_SECONDS));
    for (let i = 0; i < this.grown.length; i++) this.grown[i] *= fade;
    this.present = countFruit(world);
    this.version++;
  }

  /** 0 is bare, 1 is lush. Blends between cells so plants do not follow a grid. */
  lushAt(x: number, y: number): number {
    const col = Math.min(COLS - 1.001, Math.max(0, x / CELL - 0.5));
    const row = Math.min(ROWS - 1.001, Math.max(0, y / CELL - 0.5));
    const c = Math.floor(col);
    const r = Math.floor(row);
    const u = col - c;
    const v = row - r;
    const at = (i: number): number => Math.max(this.present[i], this.grown[i]);
    const i = r * COLS + c;
    const fruit =
      (at(i) * (1 - u) + at(i + 1) * u) * (1 - v) + (at(i + COLS) * (1 - u) + at(i + COLS + 1) * u) * v;
    const t = Math.min(1, Math.max(0, (fruit - 1) / 6.5));
    return t * t * (3 - 2 * t);
  }
}

function countFruit(world: World): Float32Array<ArrayBuffer> {
  const grid = new Float32Array(COLS * ROWS);
  for (const fruit of world.food) spread(grid, fruit.x, fruit.y);
  return grid;
}

function spread(grid: Float32Array, x: number, y: number): void {
  const col = Math.floor(x / CELL);
  const row = Math.floor(y / CELL);
  for (let r = Math.max(0, row - 3); r <= Math.min(ROWS - 1, row + 3); r++) {
    for (let c = Math.max(0, col - 3); c <= Math.min(COLS - 1, col + 3); c++) {
      const dx = (c + 0.5) * CELL - x;
      const dy = (r + 0.5) * CELL - y;
      grid[r * COLS + c] += Math.exp(-(dx * dx + dy * dy) / (2 * REACH * REACH));
    }
  }
}
