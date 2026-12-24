import { describe, expect, it } from 'vitest';
import { Controller } from '../src/controller';
import { MAX_REPLAY_TICK, decodeReplay, encodeReplay, fingerprint, type Replay } from '../src/replay';
import { digest } from '../src/sim/digest';
import { World } from '../src/sim/world';
import { run } from './helpers';

const sample: Replay = {
  seed: 42,
  rain: [{ tick: 310, destination: 'east' }, { tick: 900, destination: 'west' }],
  tick: 1780,
  pick: { id: 82, reference: false },
  check: '0123abcd',
};

function stepTo(c: Controller, tick: number): Controller {
  while (c.world.tick < tick) c.stepOnce();
  return c;
}

describe('replay links', () => {
  it('are short and survive a round trip', () => {
    const text = encodeReplay(sample);
    expect(text).toBe('#replay=1&seed=42&rain=310e.900w&tick=1780&pick=82&check=0123abcd');
    expect(decodeReplay(text)).toEqual({ ok: true, replay: sample });
    const plain = { ...sample, rain: [], pick: null, tick: 0 };
    expect(decodeReplay(encodeReplay(plain))).toEqual({ ok: true, replay: plain });
    const picked = { ...sample, pick: { id: 9, reference: true } };
    expect(decodeReplay(encodeReplay(picked))).toEqual({ ok: true, replay: picked });
  });

  const valid = encodeReplay(sample);
  it.each([
    ['another rules version', valid.replace('replay=1', 'replay=2')],
    ['a missing seed', valid.replace('&seed=42', '')],
    ['a repeated field', `${valid}&seed=7`],
    ['an unknown field', `${valid}&name=x`],
    ['a fractional seed', valid.replace('seed=42', 'seed=4.2')],
    ['a negative tick', valid.replace('tick=1780', 'tick=-1')],
    ['a seed out of range', valid.replace('seed=42', 'seed=4294967296')],
    ['a tick past the limit', valid.replace('tick=1780', `tick=${MAX_REPLAY_TICK + 1}`)],
    ['changes out of order', valid.replace('310e.900w', '900e.310w')],
    ['two changes at one tick', valid.replace('310e.900w', '310e.310w')],
    ['a change to the current bank', valid.replace('310e.900w', '310w')],
    ['an unknown bank', valid.replace('310e.900w', '310n')],
    ['a change after the end', valid.replace('310e.900w', '1782e')],
    ['a change at tick zero', valid.replace('310e.900w', '0e')],
    ['a bad creature', valid.replace('pick=82', 'pick=0')],
    ['a reference pick with no split', encodeReplay({ ...sample, rain: [], pick: { id: 1, reference: true } })],
    ['markup', valid.replace('check=0123abcd', 'check=<img src=x>')],
    ['an oversized link', valid + '0'.repeat(1300)],
  ])('reject %s', (_, text) => {
    expect(decodeReplay(text)).toMatchObject({ ok: false });
  });

  it('rebuild the same pair of worlds, and the same next step', () => {
    const live = new Controller(42);
    live.pause();
    stepTo(live, 309);
    live.moveRain('east');
    stepTo(live, 899);
    live.moveRain('west');
    stepTo(live, 1200);

    const again = new Controller(7);
    again.replay({ seed: 42, rain: live.world.rainLog, tick: 1200, pick: null });
    again.pause();
    stepTo(again, 1200);
    expect(fingerprint(again.world)).toBe(fingerprint(live.world));
    expect(digest(again.twin!)).toBe(digest(live.twin!));
    expect(again.world.history).toEqual(live.world.history);
    live.stepOnce();
    again.stepOnce();
    expect(digest(again.world)).toBe(digest(live.world));
    // The reference is an ordinary run in which the rain never moved.
    expect(digest(again.twin!)).toBe(digest(run(new World(42), 1201)));
  });

  it('stop following the script once the visitor moves the rain', () => {
    const c = new Controller(42);
    const rain = [{ tick: 20, destination: 'east' }, { tick: 40, destination: 'west' }] as const;
    c.replay({ seed: 42, rain, tick: 50, pick: null });
    c.pause();
    stepTo(c, 30);
    c.moveRain('west');
    c.moveRain('east');
    stepTo(c, 60);
    expect(c.world.rain).toBe('east');
    expect(c.replayingTo).toBeNull();
    c.reset(42);
    c.pause();
    stepTo(c, 60);
    expect(c.world.rainLog).toEqual([]);
  });

  const vetch = {
    seed: 42, rain: [{ tick: 310, destination: 'east' }], tick: 1780, pick: { id: 82, reference: false },
  } as const;

  it('hold the family from the first tick, and select the creature at its birth', () => {
    const c = new Controller(1);
    c.replay(vetch, 55);
    c.pause();
    expect(c.selection!.creature.id).toBe(55);
    while (!c.world.find(82)) {
      expect(c.selection!.creature.founderId).toBe(55);
      c.stepOnce();
    }
    expect(c.selection!.creature.id).toBe(82);
    expect(c.selection!.creature.age).toBe(0);
    stepTo(c, 1780);
    expect(c.selection!.creature.id).toBe(82);
    expect(c.selection!.creature.founderId).toBe(55);
  });

  it.each([1, 4, 16] as const)('pause on the shared tick at %i\u00d7, then continue on request', (speed) => {
    const c = new Controller(1, undefined, () => 0);
    let ended = 0;
    c.onScriptEnd = () => { ended++; };
    c.replay({ ...vetch, tick: 401 }, 55);
    c.speed = speed;
    for (let i = 0; i < 2000; i++) c.advance(41);
    expect(c.world.tick).toBe(401);
    expect(c.twin!.tick).toBe(401);
    expect([c.playing, ended]).toEqual([false, 1]);
    c.play();
    for (let i = 0; i < 20; i++) c.advance(41);
    expect(c.world.tick).toBeGreaterThan(401);
    expect(ended).toBe(1);
  });

  it('keep a choice the visitor makes during the replay', () => {
    const c = new Controller(1);
    c.replay(vetch, 55);
    c.pause();
    c.select(3);
    stepTo(c, 309);
    expect(c.selection!.creature.id).toBe(3);
  });

  it('find a pick in the reference valley, and a change still waiting at the end', () => {
    const c = new Controller(1);
    c.replay({ ...vetch, pick: { id: 82, reference: true }, tick: 400 }, 55);
    c.pause();
    stepTo(c, 309);
    expect(c.selection!.creature.id).toBe(55);
    stepTo(c, 400);
    expect(c.selection!.world).toBe(c.twin);
    expect(c.selection!.creature.id).toBe(82);

    c.replay({ ...vetch, tick: 309 });
    c.pause();
    stepTo(c, 309);
    expect(c.playing).toBe(false);
    expect(c.world.rainLog).toEqual([]);
    expect(c.world.upcomingRain).toBe('east');
  });
});
