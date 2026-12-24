import { describe, expect, it } from 'vitest';
import { Controller } from '../src/controller';
import { compareSentence, describeRain, headline } from '../src/outcome';
import { DEFAULT_CONFIG } from '../src/sim/config';
import { World } from '../src/sim/world';
import { emptyWorld, run } from './helpers';

/** `families` lists one founder per entry, each placed on a bank. */
function valley(families: ('west' | 'east')[]): World {
  const world = emptyWorld();
  for (const bank of families) {
    world.addFounder({ x: bank === 'west' ? 50 : 900, y: 200, heading: 0, energy: 60 });
  }
  world.rainLog.push({ tick: 0, destination: 'east' });
  return world;
}

describe('headline', () => {
  it('counts a family by founder, or the east bank with its denominator', () => {
    const world = valley(['west', 'east', 'east']);
    expect(headline(world, 1)).toEqual({ value: '1', label: 'living in the Fern family' });
    expect(headline(world, null)).toEqual({ value: '67%', label: 'on the east bank, 2 of 3' });
    expect(headline(emptyWorld(), null).value).toBe('—');
  });
});

describe('comparison sentence', () => {
  const say = (here: World, there: World, id: number | null): string => compareSentence(here, there, id);

  it('covers a difference, a tie and extinction', () => {
    const both = valley(['west', 'east']);
    const first = valley(['west']);
    expect(say(both, both, 1)).toBe('Fern has 1 living member in each valley.');
    expect(say(first, both, 2)).toBe('Sorrel has died out here and has 1 living member where the rain stayed west.');
    expect(say(both, first, 2)).toBe('Sorrel has 1 living member here and has died out where the rain stayed west.');
    expect(say(first, first, 2)).toBe('Sorrel has died out in both valleys.');
    expect(say(both, first, null)).toBe(
      'Here 1 of 2 live on the east bank. Where the rain stayed west, 0 of 1 live on the east bank.',
    );
    expect(say(valley([]), first, null)).toContain('Here nobody is left.');
  });

  it('says so while a paused change has not been applied', () => {
    const c = new Controller(42);
    c.pause();
    c.moveRain('east');
    expect(say(c.world, c.twin!, 1)).toBe('Both valleys are still identical.');
    expect(describeRain(c.world, 30)).toBe('Rain moves east on the next tick');
    c.stepOnce();
    expect(describeRain(c.world, 30)).toBe('Rain moved east at 0.0 s');
  });
});

describe('two worlds', () => {
  it('keep running while one of them still has creatures', () => {
    const scarce = {
      ...DEFAULT_CONFIG,
      food: { ...DEFAULT_CONFIG.food, initial: 0, spawnEveryTicks: Number.MAX_SAFE_INTEGER },
    };
    const c = new Controller(42, scarce);
    c.pause();
    c.moveRain('east');
    c.stepOnce();
    c.twin!.creatures[0].energy = 93; // more than any founder starts with
    while (c.world.extinctAt === null) c.stepOnce();
    expect(c.twin!.creatures.length).toBeGreaterThan(0);
    expect(c.over).toBe(false);
    const { tick } = c.twin!;
    c.stepOnce();
    expect(c.twin!.tick).toBe(tick + 1);
    while (!c.over) c.stepOnce();
    c.play();
    expect(c.playing).toBe(false);
  });

  it('apply a paused rain change once, on the next tick', () => {
    const c = new Controller(42);
    c.pause();
    for (let i = 0; i < 309; i++) c.stepOnce();
    c.moveRain('east');
    expect(c.world.rainLog).toEqual([]);
    c.stepOnce();
    c.stepOnce();
    expect(c.world.rainLog).toEqual([{ tick: 310, destination: 'east' }]);
    expect(c.twin!.rainLog).toEqual([]);
  });
});

describe('descent', () => {
  it('offers a living descendant after the selected creature dies', () => {
    const c = new Controller(42);
    c.pause();
    run(c.world, 309);
    c.select(82);
    while (c.selection!.diedAt === null) c.stepOnce();
    const heir = c.livingDescendant();
    expect(heir).not.toBeNull();
    // Walk up through the births to make sure it really descends from 82.
    expect(c.selection!.line.has(heir!.parentId!)).toBe(true);
    expect(heir!.founderId).toBe(55);
    c.select(82);
    expect(c.selection!.diedAt).not.toBeNull();
  });
});
