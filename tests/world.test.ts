import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG } from '../src/sim/config';
import { isWater, placeOf, riverCenter } from '../src/sim/river';
import { reflect, World } from '../src/sim/world';
import { emptyWorld, run } from './helpers';

describe('feeding', () => {
  it('gives a contested fruit to exactly one creature', () => {
    const world = emptyWorld();
    // Zero genomes move straight ahead at 8 + 47 * 0.5 = 31.5 units per second.
    const a = world.addFounder({ x: 195, y: 200, heading: 0, energy: 50 });
    const b = world.addFounder({ x: 205, y: 200, heading: Math.PI, energy: 50 });
    world.addFruit(200, 200);
    world.step();
    const drain = (1.6 + 1.6 * 0.25) / 30;
    expect([a.energy, b.energy].sort((p, q) => p - q)).toEqual([50 - drain, 70 - drain]);
    expect(a.foodEaten + b.foodEaten).toBe(1);
    expect(world.food).toHaveLength(0);
  });

  it('eats one fruit per tick, nearest first, ties to the lower ID', () => {
    const world = emptyWorld();
    const c = world.addFounder({ x: 200, y: 200, heading: 0, energy: 50 });
    const x = 200 + 31.5 / 30;
    world.addFruit(x, 206);
    const first = world.addFruit(x, 203);
    const tied = world.addFruit(x, 197);
    world.step();
    expect(c.foodEaten).toBe(1);
    expect(world.food.map((f) => f.id)).not.toContain(first.id);
    expect(world.food.map((f) => f.id)).toContain(tied.id);
  });

  it('caps energy at 120', () => {
    const world = emptyWorld({ population: { founders: 0, cap: 1 } });
    const c = world.addFounder({ x: 200, y: 200, heading: 0, energy: 115 });
    world.addFruit(203, 200);
    world.step();
    expect(c.energy).toBe(120);
  });

  it('removes a depleted creature before it can eat', () => {
    const world = emptyWorld();
    world.addFounder({ x: 200, y: 200, heading: 0, energy: 0.01 });
    world.addFruit(201, 200);
    world.step();
    expect(world.creatures).toHaveLength(0);
    expect(world.food).toHaveLength(1);
    expect(world.recentDeaths[0].tick).toBe(1);
    expect(world.extinctAt).toBe(1);
  });
});

describe('reproduction', () => {
  // Removing the drain isolates the split from the cost of the tick.
  const noDrain = { drain: { base: 0, throttleSquared: 0, water: 0 } };

  it('splits 100 energy into 48 and 48 and leaves the parent genome alone', () => {
    const world = emptyWorld(noDrain);
    const genome = new Float64Array(62).fill(0.25);
    const parent = world.addFounder({ x: 200, y: 200, heading: 0, energy: 100, genome });
    world.step();
    expect(world.creatures).toHaveLength(2);
    const child = world.creatures[1];
    expect(parent.energy).toBe(48);
    expect(child.energy).toBe(48);
    expect(parent.genome.every((gene) => gene === 0.25)).toBe(true);
    expect(child.genome.some((gene) => gene !== 0.25)).toBe(true);
    expect(child).toMatchObject({ parentId: parent.id, founderId: parent.id, depth: 1, age: 0 });
    expect([child.x, child.y]).toEqual([parent.x, parent.y]);
    expect(parent.childIds).toEqual([child.id]);
  });

  it('waits below the threshold, and keeps energy when the world is full', () => {
    const below = emptyWorld(noDrain);
    below.addFounder({ x: 200, y: 200, heading: 0, energy: 93.9 });
    expect(run(below, 5).births).toBe(0);

    const full = emptyWorld({ ...noDrain, population: { founders: 0, cap: 2 } });
    const a = full.addFounder({ x: 200, y: 200, heading: 0, energy: 100 });
    full.addFounder({ x: 300, y: 200, heading: 0, energy: 20 });
    run(full, 5);
    expect(full.births).toBe(0);
    expect(a.energy).toBe(100);
  });
});

describe('movement', () => {
  it('reflects position and heading at every wall', () => {
    const { width, height } = DEFAULT_CONFIG.world;
    const cases = [
      { x: -3, y: 100, heading: Math.PI, to: { x: 3, y: 100, heading: 0 } },
      { x: width + 2, y: 100, heading: 0, to: { x: width - 2, y: 100, heading: -Math.PI } },
      { x: 50, y: -1, heading: -Math.PI / 2, to: { x: 50, y: 1, heading: Math.PI / 2 } },
      { x: 50, y: height + 4, heading: Math.PI / 2, to: { x: 50, y: height - 4, heading: -Math.PI / 2 } },
    ];
    for (const { to, ...body } of cases) {
      reflect(body, DEFAULT_CONFIG);
      expect(body.x).toBeCloseTo(to.x, 10);
      expect(body.y).toBeCloseTo(to.y, 10);
      expect(body.heading).toBeCloseTo(to.heading, 10);
    }
  });

  it('slows by 0.55 and drains 0.5 more per second in water', () => {
    const world = emptyWorld();
    const dry = world.addFounder({ x: 100, y: 200, heading: 0, energy: 60 });
    const riverX = riverCenter(DEFAULT_CONFIG, 200);
    const wet = world.addFounder({ x: riverX, y: 200, heading: 0, energy: 60 });
    world.step();
    expect(dry.x - 100).toBeCloseTo(31.5 / 30, 10);
    expect(wet.x - riverX).toBeCloseTo((31.5 * 0.55) / 30, 10);
    expect(60 - dry.energy).toBeCloseTo(2 / 30, 10);
    expect(60 - wet.energy).toBeCloseTo(2.5 / 30, 10);
  });
});

describe('rain', () => {
  it('leaves existing fruit and creatures alone, and applies at the next tick', () => {
    const world = new World(42);
    const twin = new World(42);
    const before = JSON.stringify(world.food);
    world.queueRain('east');
    expect(JSON.stringify(world.food)).toBe(before);
    expect(world.rain).toBe('west');
    world.step(); // tick 1 is not a food tick
    twin.step();
    expect(world.rain).toBe('east');
    expect(world.rainLog).toEqual([{ tick: 1, destination: 'east' }]);
    expect(world.food).toEqual(twin.food);
    expect(world.creatures).toEqual(twin.creatures);
  });

  it('cancels opposite clicks made before the next tick', () => {
    const world = new World(42);
    world.queueRain('east');
    expect(world.upcomingRain).toBe('east');
    world.queueRain('west');
    expect(world.upcomingRain).toBe('west');
    world.step();
    expect(world.rainLog).toEqual([]);
  });

  it('redirects about 80% of new fruit, always onto dry ground', () => {
    for (const rain of ['west', 'east'] as const) {
      const world = new World(3, {
        ...DEFAULT_CONFIG,
        initialRain: rain,
        population: { founders: 0, cap: 0 },
        food: { ...DEFAULT_CONFIG.food, initial: 4000, cap: 4000 },
      });
      const places = world.food.map((f) => placeOf(DEFAULT_CONFIG, f.x, f.y));
      expect(places).not.toContain('river');
      expect(places.filter((p) => p === rain).length / 4000).toBeCloseTo(0.8, 1);
    }
  });

  it('spends the same food draws at the cap', () => {
    const food = { ...DEFAULT_CONFIG.food, initial: 10 };
    const population = { founders: 0, cap: 0 };
    const full = run(new World(9, { ...DEFAULT_CONFIG, population, food: { ...food, cap: 10 } }), 400);
    const free = run(new World(9, { ...DEFAULT_CONFIG, population, food: { ...food, cap: 999 } }), 400);
    expect(full.food).toHaveLength(10);
    expect(free.food).toHaveLength(110);
    expect(full.internals()[3]).toBe(free.internals()[3]);
  });
});

describe('crossings', () => {
  it('counts a creature once it stands on the opposite dry bank, once per direction', () => {
    const world = emptyWorld({ drain: { base: 0, throttleSquared: 0, water: 0 } });
    const start = riverCenter(DEFAULT_CONFIG, 200) - 60;
    const c = world.addFounder({ x: start, y: 200, heading: 0, energy: 60 });
    while (!isWater(DEFAULT_CONFIG, c.x, c.y)) world.step();
    expect(world.crossings).toEqual({ eastward: 0, westward: 0 });
    run(world, 300);
    expect(placeOf(DEFAULT_CONFIG, c.x, c.y)).toBe('east');
    expect(world.crossings).toEqual({ eastward: 1, westward: 0 });
  });
});
