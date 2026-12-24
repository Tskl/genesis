import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG } from '../src/sim/config';
import { World } from '../src/sim/world';
import { run } from './helpers';

function check(world: World): void {
  const { config, creatures, food } = world;
  const { alive, west, river, east } = world.census();
  expect(alive).toBe(world.initial + world.births - world.deaths);
  expect(west + river + east).toBe(alive);
  expect(alive).toBeLessThanOrEqual(config.population.cap);
  expect(food.length).toBeLessThanOrEqual(config.food.cap);
  expect(new Set(creatures.map((c) => c.id)).size).toBe(alive);
  for (const c of creatures) {
    const ok =
      [c.x, c.y, c.heading, c.energy, ...c.genome].every(Number.isFinite) &&
      c.x >= 0 && c.x <= config.world.width &&
      c.y >= 0 && c.y <= config.world.height &&
      c.energy > 0 && c.energy <= config.energy.max &&
      c.genome.every((gene) => Math.abs(gene) <= config.mutation.limit);
    if (!ok) throw new Error(`Invalid creature ${c.id} at tick ${world.tick}`);
  }
}

describe('invariants', () => {
  it.each([42, 7, 2027])('hold through a rain change, seed %i', (seed) => {
    const world = new World(seed);
    world.scheduleRain(901, 'east');
    for (let i = 0; i < 2400; i++) {
      world.step();
      if (i % 20 === 0) check(world);
    }
    check(world);
  });

  it('hold at the population cap', () => {
    const world = new World(42, {
      ...DEFAULT_CONFIG,
      population: { founders: 72, cap: 80 },
      food: { ...DEFAULT_CONFIG.food, spawnEveryTicks: 1 },
    });
    let reachedCap = false;
    for (let i = 0; i < 1500; i++) {
      world.step();
      check(world);
      reachedCap ||= world.creatures.length === 80;
    }
    expect(reachedCap).toBe(true);
  });

  it('allow no births after extinction', () => {
    const world = new World(42, {
      ...DEFAULT_CONFIG,
      food: { ...DEFAULT_CONFIG.food, initial: 0, spawnEveryTicks: Number.MAX_SAFE_INTEGER },
    });
    run(world, 2000);
    expect(world.extinctAt).not.toBeNull();
    const { births, extinctAt } = world;
    run(world, 500);
    expect(world).toMatchObject({ births, extinctAt });
    expect(world.census()).toEqual({ alive: 0, west: 0, river: 0, east: 0 });
    expect(world.deepestLineage()).toBeNull();
  });

  it('bound history and death records', () => {
    const memory = { historySamples: 10, deathRecords: 5 };
    const world = run(new World(42, { ...DEFAULT_CONFIG, memory }), 1500);
    expect(world.history).toHaveLength(10);
    expect(world.history.at(-1)!.tick).toBe(1500);
    expect(world.deaths).toBeGreaterThan(5);
    expect(world.recentDeaths).toHaveLength(5);
  });
});
