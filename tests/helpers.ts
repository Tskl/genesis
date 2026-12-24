import { DEFAULT_CONFIG, type SimConfig } from '../src/sim/config';
import { World } from '../src/sim/world';

/** A world with the real rules and nothing in it, so a test places exactly what it needs. */
export function emptyWorld(overrides: Partial<SimConfig> = {}, seed = 1): World {
  return new World(seed, {
    ...DEFAULT_CONFIG,
    population: { ...DEFAULT_CONFIG.population, founders: 0 },
    food: { ...DEFAULT_CONFIG.food, initial: 0, spawnEveryTicks: Number.MAX_SAFE_INTEGER },
    ...overrides,
  });
}

export function run(world: World, ticks: number): World {
  for (let i = 0; i < ticks; i++) world.step();
  return world;
}
