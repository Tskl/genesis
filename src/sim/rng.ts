/**
 * Mulberry32: a 32-bit seeded generator. It is small, fast and good enough for a toy world.
 * It is not cryptographic. The whole state is one integer, so a stream is easy to digest.
 */
export class Rng {
  private state: number;

  constructor(seed: number) {
    this.state = seed >>> 0;
  }

  /** Uniform in [0, 1). */
  next(): number {
    this.state = (this.state + 0x6d2b79f5) >>> 0;
    let t = this.state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  range(min: number, max: number): number {
    return min + (max - min) * this.next();
  }

  /** A second stream that continues from the same point. */
  clone(): Rng {
    return new Rng(this.state);
  }

  /** Current state, for digests. */
  peek(): number {
    return this.state;
  }
}

/** Independent streams: a change in how one is consumed leaves the others untouched. */
export const STREAM_OFFSETS = { life: 0, food: 17, order: 101, visuals: 1013 } as const;

export type StreamName = keyof typeof STREAM_OFFSETS;

export function createStream(seed: number, name: StreamName): Rng {
  return new Rng(seed + STREAM_OFFSETS[name]);
}

/** In-place Fisher-Yates shuffle. */
export function shuffle<T>(items: T[], rng: Rng): T[] {
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(rng.next() * (i + 1));
    const swap = items[i];
    items[i] = items[j];
    items[j] = swap;
  }
  return items;
}
