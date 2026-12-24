/**
 * sin, cos, tan and tanh with the same last digit everywhere.
 *
 * JavaScript leaves the accuracy of `Math.sin` and friends to each engine, and a difference in the
 * last digit is enough to send two runs apart. The language does fix + - * / and `Math.round`
 * exactly, so these functions use nothing else, and return the double closest to the true value.
 *
 * Numbers that need more than 53 bits are kept as an unevaluated sum of two doubles, `[high, low]`.
 * Each function tries a short calculation first. If the leftover error could change the rounding,
 * which is rare, a longer one with about 100 bits decides.
 */
type Pair = readonly [high: number, low: number];

// ---- Exact building blocks

/** The rounding error of the latest `sum` or `product`. A variable, to avoid allocating pairs. */
let lost = 0;

function sum(a: number, b: number): number {
  const s = a + b;
  const t = s - a;
  lost = a - (s - t) + (b - t);
  return s;
}

function product(a: number, b: number): number {
  const p = a * b;
  // Split each factor in two halves of 26 bits, whose products are exact.
  let t = 134217729 * a;
  const aHigh = t - (t - a);
  const aLow = a - aHigh;
  t = 134217729 * b;
  const bHigh = t - (t - b);
  const bLow = b - bHigh;
  lost = aHigh * bHigh - p + aHigh * bLow + aLow * bHigh + aLow * bLow;
  return p;
}

function tidy(high: number, low: number): Pair {
  const s = high + low;
  return [s, low - (s - high)];
}

function add(a: Pair, b: Pair): Pair {
  const high = sum(a[0], b[0]);
  const highLost = lost;
  const low = sum(a[1], b[1]);
  const lowLost = lost;
  const first = tidy(high, highLost + low);
  return tidy(first[0], first[1] + lowLost);
}

function multiply(a: Pair, b: Pair): Pair {
  const p = product(a[0], b[0]);
  return tidy(p, lost + (a[0] * b[1] + a[1] * b[0]));
}

function divide(a: Pair, b: Pair): Pair {
  const q1 = a[0] / b[0];
  let rest = add(a, multiply([-q1, 0], b));
  const q2 = rest[0] / b[0];
  rest = add(rest, multiply([-q2, 0], b));
  return add(tidy(q1, q2), [rest[0] / b[0], 0]);
}

const negate = (a: Pair): Pair => [-a[0], -a[1]];

// ---- The long way: Taylor series in pairs

/** 1 / n! */
const INVERSE_FACTORIAL: Pair[] = [[1, 0]];
for (let n = 1; n <= 28; n++) INVERSE_FACTORIAL.push(divide(INVERSE_FACTORIAL[n - 1], [n, 0]));

/** Pi / 2 as three doubles, about 160 bits. */
const HALF_PI = [1.5707963267948966, 6.123233995736766e-17, -1.4973849048591698e-33] as const;

/** Sum of z^i / (from + 2i)! */
function series(z: Pair, from: 0 | 1): Pair {
  let total = INVERSE_FACTORIAL[from + 24];
  for (let i = 11; i >= 0; i--) total = add(multiply(total, z), INVERSE_FACTORIAL[from + 2 * i]);
  return total;
}

// Both hold for arguments up to pi / 4.
const sinSeries = (r: Pair): Pair => multiply(r, series(negate(multiply(r, r)), 1));
const cosSeries = (r: Pair): Pair => series(negate(multiply(r, r)), 0);

/** Sine of x plus some quarter turns, as a pair. */
function longSin(x: number, quarters: number): Pair {
  const k = Math.round(x / HALF_PI[0]);
  let r: Pair = [x, 0];
  for (const part of HALF_PI) {
    const p = product(-k, part);
    r = add(r, [p, lost]);
  }
  const quadrant = (((k + quarters) % 4) + 4) % 4;
  const value = quadrant % 2 === 0 ? sinSeries(r) : cosSeries(r);
  return quadrant < 2 ? value : negate(value);
}

/** For x between 0 and 20. */
function longTanh(x: number): Pair {
  let halvings = 0;
  let s = x;
  for (; s > 0.3; s /= 2) halvings++;
  const z = multiply([s, 0], [s, 0]);
  let t = divide(multiply([s, 0], series(z, 1)), series(z, 0));
  // tanh(2a) = 2 tanh(a) / (1 + tanh(a)^2)
  for (; halvings > 0; halvings--) t = divide([2 * t[0], 2 * t[1]], add([1, 0], multiply(t, t)));
  return t;
}

// ---- The short way: a table entry nearby, then a small correction

/** Entries per half turn. */
const STEPS = 64;
/** sin(k pi / 64), as high and low parts. A quarter turn further along holds the cosine. */
const SIN_HIGH = new Float64Array(2 * STEPS);
const SIN_LOW = new Float64Array(2 * STEPS);
for (let k = 0; k < 2 * STEPS; k++) {
  // Fold onto the first eighth of a turn, where the series are accurate.
  const inHalf = k % STEPS;
  const inQuarter = Math.min(inHalf, STEPS - inHalf);
  const angle = (n: number): Pair => multiply([HALF_PI[0], HALF_PI[1]], [n / 32, 0]);
  const value = inQuarter <= 16 ? sinSeries(angle(inQuarter)) : cosSeries(angle(32 - inQuarter));
  [SIN_HIGH[k], SIN_LOW[k]] = k < STEPS ? value : negate(value);
}

/** tanh(k / 64) up to 20, where tanh becomes 1 in double precision. */
const TANH_LIMIT = 20;
const TANH_HIGH = new Float64Array(TANH_LIMIT * 64 + 1);
const TANH_LOW = new Float64Array(TANH_LIMIT * 64 + 1);
for (let k = 1; k < TANH_HIGH.length; k++) [TANH_HIGH[k], TANH_LOW[k]] = longTanh(k / 64);

// Pi / 64 in three parts. The first two have 33 bits, so a small whole number times each is exact.
const STEP_1 = 0.049087385210441425;
const STEP_2 = 1.8990939082199894e-12;
const STEP_3 = 6.319582027487346e-23;
const PER_STEP = 20.371832715762604;
/** Beyond this many steps the reduction above loses its margin. */
const MAX_STEPS = 1000;

/** Sine of x plus some quarter turns. */
function shiftedSin(x: number, quarters: 0 | 1): number {
  const k = Math.round(x * PER_STEP);
  if (!(Math.abs(k) <= MAX_STEPS)) return longSin(x, quarters)[0];

  // x = k steps + r + rLow, with |r| below 0.025
  const partial = sum(x - k * STEP_1, -k * STEP_2);
  const partialLow = lost - k * STEP_3;
  const r = partial + partialLow;
  const rLow = partialLow - (r - partial);

  // sin(a + r) = sin a cos r + cos a sin r
  const at = (k + 32 * quarters) & (2 * STEPS - 1);
  const sinA = SIN_HIGH[at];
  const cosA = SIN_HIGH[(at + 32) & (2 * STEPS - 1)];
  const cosALow = SIN_LOW[(at + 32) & (2 * STEPS - 1)];
  const r2 = r * r;
  const cosRest = r2 * (-1 / 2 + r2 * (1 / 24 - r2 * (1 / 720 - r2 / 40320)));
  const sinRest = r * r2 * (-1 / 6 + r2 * (1 / 120 - r2 * (1 / 5040 - r2 / 362880)));
  const main = product(cosA, r);
  const mainLow = lost + cosALow * r + cosA * rLow;
  const high = sum(sinA, main);
  const low = lost + SIN_LOW[at] + mainLow + (cosA * sinRest + sinA * (cosRest - r * rLow));

  // Whatever the error is within this margin, the rounded result must be the same.
  const margin = sinA === 0 ? Math.abs(high) * 2 ** -60 : 2 ** -61;
  const rounded = high + (low - margin);
  return rounded === high + (low + margin) ? rounded : longSin(x, quarters)[0];
}

export function sin(x: number): number {
  return x === 0 ? x : shiftedSin(x, 0);
}

export function cos(x: number): number {
  return shiftedSin(x, 1);
}

/** Not optimized. The simulation needs it for one constant angle. */
export function tan(x: number): number {
  return x === 0 ? x : divide(longSin(x, 0), longSin(x, 1))[0];
}

export function tanh(x: number): number {
  const a = Math.abs(x);
  if (a === 0 || a !== a) return x;
  if (a >= TANH_LIMIT) return x > 0 ? 1 : -1;

  // a = k / 64 + b, and b is exact
  const k = Math.round(a * 64);
  const b = a - k / 64;
  const b2 = b * b;
  const tLow = b * b2 * (-1 / 3 + b2 * (2 / 15 - b2 * (17 / 315 - (b2 * 62) / 2835)));

  // tanh(c + b) = (tanh c + t) / (1 + tanh c * t), with t = tanh b = b + tLow
  const c = TANH_HIGH[k];
  const cLow = TANH_LOW[k];
  const top = sum(c, b);
  const topLow = lost + cLow + tLow;
  const cross = product(c, b);
  const crossLow = lost + cLow * b + c * tLow;
  const bottom = sum(1, cross);
  const bottomLow = lost + crossLow;
  const q = top / bottom;
  const back = product(q, bottom);
  const qLow = (top - back - lost - q * bottomLow + topLow) / (bottom + bottomLow);

  const margin = q * 2 ** -62;
  let value = q + (qLow - margin);
  if (value !== q + (qLow + margin)) value = longTanh(a)[0];
  return x > 0 ? value : -value;
}
