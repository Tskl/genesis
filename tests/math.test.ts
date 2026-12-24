import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { cos, sin, tan, tanh } from '../src/sim/math';

const functions = { sin, cos, tan, tanh };

/** Computed with 260-bit arithmetic, then rounded once to the nearest double. */
const REFERENCE: [keyof typeof functions, number, number][] = [
  ['sin', 1e-05, 9.999999999833334e-06],
  ['sin', 0.0245, 0.02449754905272688],
  ['sin', 0.35, 0.34289780745545134],
  ['sin', 1.5707963267948966, 1.0],
  ['sin', 2.5, 0.5984721441039565],
  ['sin', 3.141592653589793, 1.2246467991473532e-16],
  ['sin', -6.2, 0.0830894028174964],
  ['sin', 19.05, 0.19910453764919822],
  ['cos', 1e-05, 0.99999999995],
  ['cos', 0.0245, 0.9996998900122023],
  ['cos', 0.35, 0.9393727128473789],
  ['cos', 1.5707963267948966, 6.123233995736766e-17],
  ['cos', 2.5, -0.8011436155469337],
  ['cos', 3.141592653589793, -1.0],
  ['cos', -6.2, 0.9965420970232175],
  ['cos', 19.05, 0.9799782564360798],
  ['tan', 1e-05, 1.0000000000333334e-05],
  ['tan', 0.0245, 0.024504903218932898],
  ['tan', 0.35, 0.36502849483042454],
  ['tan', 1.5707963267948966, 1.633123935319537e+16],
  ['tan', 2.5, -0.7470222972386603],
  ['tan', 3.141592653589793, -1.2246467991473532e-16],
  ['tan', -6.2, 0.08337771486592861],
  ['tan', 19.05, 0.20317240340952916],
  ['tanh', 1e-05, 9.999999999666668e-06],
  ['tanh', 0.0245, 0.02449509913502765],
  ['tanh', 0.35, 0.3363755443363322],
  ['tanh', 1.5707963267948966, 0.9171523356672744],
  ['tanh', 2.5, 0.9866142981514303],
  ['tanh', 3.141592653589793, 0.99627207622075],
  ['tanh', -6.2, -0.9999917628565104],
  ['tanh', 19.05, 0.9999999999999999],
];

describe('portable math', () => {
  it.each(REFERENCE)('%s(%d) is the nearest double', (name, x, expected) => {
    expect(functions[name](x)).toBe(expected);
  });

  it('matches the reference in every bit on a grid of 20,000 points', () => {
    // FNV-1a over the raw bits. The expected values come from the same 260-bit reference.
    const checksum = (f: (x: number) => number): number => {
      const float = new Float64Array(1);
      const words = new Uint32Array(float.buffer);
      let hash = 0x811c9dc5;
      for (let i = 0; i < 20_000; i++) {
        float[0] = f((i - 10_000) * 0.00071);
        for (const word of words) hash = Math.imul(hash ^ word, 0x01000193);
      }
      return hash >>> 0;
    };
    expect([sin, cos, tanh].map(checksum)).toEqual([2993717176, 3414798135, 2922084806]);
  });

  it('handles the edges', () => {
    expect([sin(0), cos(0), tan(0), tanh(0)]).toEqual([0, 1, 0, 0]);
    expect(Object.is(sin(-0), -0)).toBe(true);
    expect([tanh(25), tanh(-25), tanh(Infinity)]).toEqual([1, -1, 1]);
    expect(sin(-1.2)).toBe(-sin(1.2));
    expect([sin(NaN), cos(NaN), tanh(NaN)]).toEqual([NaN, NaN, NaN]);
  });

  it('is what the simulation uses: no engine-dependent function is left in src/sim', () => {
    const inexact = /Math\.(a?sinh?|a?cosh?|a?tanh?|atan2|exp|expm1|log\w*|pow|cbrt|hypot)\b/;
    for (const file of readdirSync('src/sim')) {
      const code = readFileSync(`src/sim/${file}`, 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*/g, '');
      expect(code, file).not.toMatch(inexact);
      if (file !== 'math.ts') expect(code, file).not.toMatch(/\w \*\* /);
    }
  });
});
