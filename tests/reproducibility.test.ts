import { describe, expect, it } from 'vitest';
import { Controller, type Speed } from '../src/controller';
import { DEFAULT_CONFIG } from '../src/sim/config';
import { digest } from '../src/sim/digest';
import { World } from '../src/sim/world';
import { run } from './helpers';

describe('reproducibility', () => {
  it('repeats exactly for the same seed and event log', () => {
    const play = (seed: number, rainAt: number): string => {
      const world = new World(seed);
      world.scheduleRain(rainAt, 'east');
      return digest(run(world, 900));
    };
    expect(play(42, 301)).toBe(play(42, 301));
    expect(play(42, 301)).not.toBe(play(42, 401));
    expect(play(42, 301)).not.toBe(play(7, 301));
  });

  it('is unchanged by inspecting creatures', () => {
    const watched = new Controller(42);
    const alone = new World(42);
    watched.pause();
    for (let i = 0; i < 400; i++) {
      watched.selectNext();
      watched.stepOnce();
      alone.step();
    }
    const before = digest(watched.world);
    watched.select(watched.world.creatures[0].id);
    watched.world.census();
    watched.select(null);
    expect(digest(watched.world)).toBe(before);
    expect(before).toBe(digest(alone));
  });

  it('reaches the same state at 1x and 4x, whatever the frame rate', () => {
    const stateAt600 = (speed: Speed, frameMs: number): string => {
      const c = new Controller(42, DEFAULT_CONFIG, () => 0);
      c.speed = speed;
      let state = '';
      c.onTick = (world) => {
        if (world.tick === 600) state = digest(world);
      };
      while (!state) c.advance(frameMs);
      return state;
    };
    const reference = digest(run(new World(42), 600));
    expect(stateAt600(1, 16.7)).toBe(reference);
    expect(stateAt600(4, 16.7)).toBe(reference);
    expect(stateAt600(4, 41)).toBe(reference);
  });

  it('restores everything on reset', () => {
    const c = new Controller(42);
    c.selectNext();
    c.moveRain('east');
    c.pause();
    for (let i = 0; i < 300; i++) c.stepOnce();
    c.moveRain('west');
    c.reset(42);
    expect(digest(c.world)).toBe(digest(new World(42)));
    expect(c.world).toMatchObject({ tick: 0, rain: 'west', upcomingRain: 'west', rainLog: [] });
    expect(c.world.history).toHaveLength(1);
    expect(c.selection).toBeNull();
  });
});

describe('controller', () => {
  it('runs 30 ticks per second at 1x and drops a long backlog', () => {
    const c = new Controller(42, DEFAULT_CONFIG, () => 0);
    for (let i = 0; i < 10; i++) c.advance(100);
    expect(c.world.tick).toBeGreaterThanOrEqual(29);
    expect(c.world.tick).toBeLessThanOrEqual(30);
    expect(c.advance(60_000)).toBeLessThanOrEqual(8);
  });

  it('steps one tick only while paused', () => {
    const c = new Controller(42);
    c.stepOnce();
    expect(c.world.tick).toBe(0);
    c.pause();
    c.stepOnce();
    expect(c.world.tick).toBe(1);
    expect(c.advance(1000)).toBe(0);
  });

  it('keeps the final reading of a selected creature that dies', () => {
    const c = new Controller(42);
    c.pause();
    c.select(1);
    while (c.selection!.diedAt === null && c.world.tick < 20_000) c.stepOnce();
    const { creature, diedAt } = c.selection!;
    expect(diedAt).toBe(c.world.tick);
    expect(creature.id).toBe(1);
    expect(creature.energy).toBeLessThanOrEqual(0);
    expect(creature.age).toBe(diedAt);
  });
});
