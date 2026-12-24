import { DEFAULT_CONFIG as config } from './sim/config';
import type { World } from './sim/world';
import { creatureName, familyName } from './names';

export interface FamilySample {
  tick: number;
  /** Living creatures per founder ID. Families that have died out are absent. */
  counts: Map<number, number>;
}

export interface Moment {
  id: number;
  tick: number;
  founderId: number | null;
  text: string;
  /** False when it only matters to someone following that family. */
  notable: boolean;
}

export function countByFamily(world: World): Map<number, number> {
  const counts = new Map<number, number>();
  for (const c of world.creatures) counts.set(c.founderId, (counts.get(c.founderId) ?? 0) + 1);
  return counts;
}

const NOTABLE_FAMILY = 5;
const SIZES = [10, 20, 40, 80];
const FEW_LEFT = [10, 5, 3, 2];
const KEPT_MOMENTS = 60;

/** Watches one world and writes down what happened to its families. Changes nothing in it. */
export class Story {
  samples: FamilySample[] = [];
  moments: Moment[] = [];
  private peaks = new Map<number, number>();
  private crossed = new Set<string>();
  private nextId = 1;

  constructor(world?: World) {
    if (world) this.sample(world);
  }

  /** The same past, ready to follow a different future. Earlier moments are not repeated. */
  fork(): Story {
    const copy = new Story();
    copy.samples = this.samples.slice();
    copy.peaks = new Map(this.peaks);
    copy.crossed = new Set(this.crossed);
    copy.nextId = this.nextId;
    return copy;
  }

  noteTick(world: World): void {
    for (const c of world.creatures) {
      if (c.crossedEast) this.noteCrossing(world, c, 'east');
      if (c.crossedWest) this.noteCrossing(world, c, 'west');
    }
    if (world.tick % config.ticksPerSecond === 0) this.sample(world);
  }

  private noteCrossing(world: World, c: { id: number; founderId: number }, bank: string): void {
    const key = `${c.id}${bank}`;
    if (this.crossed.has(key)) return;
    this.crossed.add(key);
    this.add(world, c.founderId, `${creatureName(c)} crossed to the ${bank} bank.`);
  }

  private sample(world: World): void {
    const before = this.samples.at(-1)?.counts;
    const counts = countByFamily(world);
    this.samples.push({ tick: world.tick, counts });
    if (this.samples.length > config.memory.historySamples) this.samples.shift();

    for (const [founderId, count] of counts) {
      const peak = this.peaks.get(founderId) ?? 0;
      if (count <= peak) continue;
      this.peaks.set(founderId, count);
      const size = SIZES.findLast((s) => peak < s && count >= s);
      if (size) this.add(world, founderId, `The ${familyName(founderId)} family has ${count} members.`);
    }
    if (!before) return;
    for (const founderId of before.keys()) {
      if (!counts.has(founderId)) this.add(world, founderId, `The ${familyName(founderId)} family has died out.`);
    }
    if (counts.size === before.size) return;
    if (counts.size === 1) {
      const [founderId] = counts.keys();
      this.add(world, null, `Only the ${familyName(founderId)} family is left.`);
    } else {
      const few = FEW_LEFT.find((n) => counts.size <= n && before.size > n);
      if (few) this.add(world, null, `${counts.size} families left.`);
    }
  }

  private add(world: World, founderId: number | null, text: string): void {
    const notable = founderId === null || (this.peaks.get(founderId) ?? 0) >= NOTABLE_FAMILY;
    this.moments.push({ id: this.nextId++, tick: world.tick, founderId, text, notable });
    if (this.moments.length > KEPT_MOMENTS) this.moments.shift();
  }
}
