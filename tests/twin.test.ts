import { describe, expect, it } from 'vitest';
import { Controller } from '../src/controller';
import { FAMILY_NAMES, creatureName, familyName } from '../src/names';
import { DEFAULT_CONFIG } from '../src/sim/config';
import { digest } from '../src/sim/digest';
import { World } from '../src/sim/world';
import { Story, countByFamily } from '../src/story';
import { run } from './helpers';

function pausedAt(tick: number): Controller {
  const c = new Controller(42);
  c.pause();
  for (let i = 0; i < tick; i++) c.stepOnce();
  return c;
}

describe('fork', () => {
  it('has the same state and the same future as its source', () => {
    const world = run(new World(42), 500);
    const copy = world.fork();
    expect(digest(copy)).toBe(digest(world));
    run(world, 700);
    run(copy, 700);
    expect(digest(copy)).toBe(digest(world));
    expect(copy.history).toEqual(world.history);
  });

  it('shares nothing that changes', () => {
    const world = run(new World(42), 500);
    const before = digest(world);
    const history = world.history.length;
    const copy = world.fork();
    copy.queueRain('east');
    run(copy, 600);
    expect(digest(world)).toBe(before);
    expect(world.history).toHaveLength(history);
    expect(world.rain).toBe('west');
    expect(digest(run(world, 600))).toBe(digest(run(new World(42), 1100)));
  });
});

describe('twin worlds', () => {
  it('split at the first rain change into the experiment\u2019s two conditions', () => {
    const c = pausedAt(300);
    c.moveRain('east');
    expect(digest(c.twin!)).toBe(digest(c.world));
    for (let i = 0; i < 600; i++) c.stepOnce();
    const moved = new World(42);
    moved.scheduleRain(301, 'east');
    expect(digest(c.world)).toBe(digest(run(moved, 900)));
    expect(digest(c.twin!)).toBe(digest(run(new World(42), 900)));
  });

  it('keep the original twin when the rain moves again, and drop it on reset', () => {
    const c = pausedAt(50);
    c.moveRain('east');
    c.stepOnce();
    const { twin } = c;
    c.moveRain('west');
    c.stepOnce();
    expect(c.twin).toBe(twin);
    expect(c.twin!.rainLog).toEqual([]);
    c.reset(42);
    expect(c.twin).toBeNull();
  });

  it('undo the split when opposite clicks cancel out', () => {
    const c = pausedAt(50);
    c.moveRain('east');
    c.moveRain('west');
    expect(c.twin).toBeNull();
    c.stepOnce();
    expect(c.world.rainLog).toEqual([]);
  });

  it('keep a selection tied to the world it was made in', () => {
    const c = pausedAt(50);
    c.moveRain('east');
    const { id } = c.twin!.creatures[0];
    c.select(id, c.twin!);
    expect(c.selection!.creature).toBe(c.twin!.find(id));
    expect(c.selection!.creature).not.toBe(c.world.find(id));
  });
});

describe('names', () => {
  it('give every founder its own', () => {
    expect(new Set(FAMILY_NAMES).size).toBe(DEFAULT_CONFIG.population.founders);
    expect(creatureName({ id: 1, founderId: 1 })).toBe(familyName(1));
    expect(creatureName({ id: 90, founderId: 1 })).toBe(`${familyName(1)} 90`);
  });
});

describe('story', () => {
  it('records families that match the world, without changing it', () => {
    const world = new World(42);
    const plain = new World(42);
    const story = new Story(world);
    let crossings = 0;
    for (let i = 0; i < 1800; i++) {
      world.step();
      plain.step();
      story.noteTick(world);
      crossings = Math.max(crossings, world.crossings.eastward + world.crossings.westward);
    }
    expect(digest(world)).toBe(digest(plain));
    const total = [...story.samples.at(-1)!.counts.values()].reduce((a, b) => a + b, 0);
    expect(total).toBe(world.creatures.length);
    expect(story.samples.at(-1)!.counts).toEqual(countByFamily(world));
    expect(story.samples).toHaveLength(61);
    expect(crossings).toBe(11);
    expect(story.moments.every((m, i, all) => i === 0 || m.id > all[i - 1].id)).toBe(true);
    expect(story.moments.some((m) => m.text.includes('crossed'))).toBe(true);
  });
});

describe('the Vetch run', () => {
  it('gives the published counts, in any engine', () => {
    const c = pausedAt(309);
    c.select(82);
    c.moveRain('east');
    while (c.world.tick < 1780) c.stepOnce();
    const vetch = (world: World): number => world.creatures.filter((x) => x.founderId === 55).length;
    expect(c.world.census()).toEqual({ alive: 71, west: 19, river: 5, east: 47 });
    expect(c.twin!.census()).toEqual({ alive: 74, west: 54, river: 3, east: 17 });
    expect([c.world.births, c.world.deaths, vetch(c.world)]).toEqual([85, 86, 17]);
    expect([c.twin!.births, c.twin!.deaths, vetch(c.twin!)]).toEqual([73, 71, 5]);
    expect(c.selection!.creature.foodEaten).toBe(15);
    expect(c.world.creatures.filter((x) => x.parentId === 82).map((x) => x.id)).toEqual([116, 132, 152]);
    expect(digest(c.world).slice(0, 8)).toBe('8d9a35ba');
  });
});
