import type { World } from './world';

/**
 * A 64-bit fingerprint of everything that can influence the future of a world, plus its counters.
 * Scheduled changes are excluded: they are part of the event log, not of the state so far.
 */
export function digest(world: World): string {
  const float = new Float64Array(1);
  const words = new Uint32Array(float.buffer);
  let a = 0x811c9dc5;
  let b = 0x9e3779b9;
  const add = (value: number): void => {
    float[0] = value;
    for (const word of words) {
      a = Math.imul(a ^ word, 0x01000193);
      a ^= a >>> 15;
      b = Math.imul(b ^ word, 0x85ebca6b);
      b ^= b >>> 13;
    }
  };

  [world.seed, world.tick, world.rain === 'west' ? 0 : 1].forEach(add);
  [world.births, world.deaths, world.crossings.eastward, world.crossings.westward].forEach(add);
  world.internals().forEach(add);
  for (const change of world.rainLog) {
    add(change.tick);
    add(change.destination === 'west' ? 0 : 1);
  }
  add(world.food.length);
  for (const fruit of world.food) [fruit.id, fruit.x, fruit.y].forEach(add);
  add(world.creatures.length);
  for (const c of world.creatures) {
    [c.id, c.founderId, c.parentId ?? -1, c.depth, c.bornAt].forEach(add);
    [c.x, c.y, c.heading, c.energy, c.age, c.foodEaten, c.childIds.length].forEach(add);
    c.genome.forEach(add);
  }
  const hex = (n: number): string => (n >>> 0).toString(16).padStart(8, '0');
  return hex(a) + hex(b);
}
