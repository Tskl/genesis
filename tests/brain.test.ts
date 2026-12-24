import { describe, expect, it } from 'vitest';
import { GENOME_LENGTH, mutatedCopy, think } from '../src/sim/brain';
import { DEFAULT_CONFIG } from '../src/sim/config';
import { Rng } from '../src/sim/rng';
import { sense, throttleOf } from '../src/sim/world';

describe('brain', () => {
  it('has 62 parameters', () => {
    expect(GENOME_LENGTH).toBe(62);
  });

  it('gives zero turn and half throttle for a zero genome', () => {
    const out = new Float64Array(2);
    think(new Float64Array(62), [1, 1, 1, 1, 1, 1, 1], out);
    expect(out[0]).toBe(0);
    expect(throttleOf(out)).toBe(0.5);
  });

  it('reads the genome as bias first, then incoming weights', () => {
    const genome = new Float64Array(62);
    genome[2] = 1.5; // hidden neuron 0, weight from input 1 (forward food)
    genome[48 + 1] = 2; // steering neuron, weight from hidden neuron 0
    genome[55] = -0.5; // throttle neuron, bias
    const out = new Float64Array(2);
    think(genome, [0, 0.5, 0, 0, 0, 0, 0], out);
    expect(out[0]).toBeCloseTo(Math.tanh(2 * Math.tanh(0.75)), 12);
    expect(out[1]).toBeCloseTo(Math.tanh(-0.5), 12);
  });

  it('mutates a copy, within bounds, at roughly the configured rate', () => {
    const parent = new Float64Array(62).fill(2.95);
    const rng = new Rng(5);
    let changed = 0;
    for (let i = 0; i < 200; i++) {
      const child = mutatedCopy(parent, rng, DEFAULT_CONFIG);
      child.forEach((gene) => {
        expect(gene).toBeLessThanOrEqual(3);
        expect(gene).toBeGreaterThanOrEqual(2.75);
        if (gene !== 2.95) changed++;
      });
    }
    expect(parent.every((gene) => gene === 2.95)).toBe(true);
    expect(changed / (200 * 62)).toBeCloseTo(0.12, 1);
  });
});

describe('senses', () => {
  const look = (fruit: [number, number][], heading = 0): number[] => {
    const out = new Float64Array(7);
    const food = fruit.map(([x, y], i) => ({ id: i + 1, x, y }));
    sense({ x: 200, y: 200, heading, energy: 60 }, food, DEFAULT_CONFIG, out);
    return [...out];
  };

  it('sees one fruit 45 units ahead as 0.5 in the middle sector only', () => {
    expect(look([[245, 200]]).slice(0, 3)).toEqual([0, 0.5, 0]);
  });

  it('separates left from right, and ignores what is behind or out of range', () => {
    expect(look([[200 + 10, 200 - 40]])[0]).toBeGreaterThan(0.5); // up on screen is left when facing east
    expect(look([[200 + 10, 200 + 40]])[2]).toBeGreaterThan(0.5);
    expect(look([[160, 200], [291, 200]]).slice(0, 3)).toEqual([0, 0, 0]);
  });

  it('keeps the strongest fruit in a sector and scales energy', () => {
    const inputs = look([[263, 200], [218, 200]]);
    expect(inputs[1]).toBeCloseTo(0.8, 12);
    expect(inputs[6]).toBe(0.6);
  });

  it('probes water ahead on each side', () => {
    // At y = 0 the river spans 422 to 538. Facing south from x = 415 the left probe is at 431.
    const out = new Float64Array(7);
    const flat = { ...DEFAULT_CONFIG, river: { ...DEFAULT_CONFIG.river, amplitude: 0 } };
    sense({ x: 415, y: 100, heading: Math.PI / 2, energy: 50 }, [], flat, out);
    expect([...out.slice(3, 6)]).toEqual([1, 0, 0]);
  });
});
