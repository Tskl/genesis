/**
 * The river experiment without a browser. Five matched pairs, one intervention.
 * Prints CSV and a paired comparison, and writes the CSV to experiment-output/results.csv.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { digest } from '../src/sim/digest';
import { World } from '../src/sim/world';

const SEEDS = [42, 7, 2027, 123, 867];
const TICKS = 5400;
const RAIN_MOVES_BEFORE = 1801;
const CHECKPOINTS = [1800, 3600, 5400];

const COLUMNS = [
  'seed', 'condition', 'tick', 'alive', 'births', 'deaths', 'west', 'river', 'east', 'food',
  'deepest_living_lineage', 'east_share', 'crossed_eastward', 'crossed_westward', 'extinct_at',
] as const;
type Row = Record<(typeof COLUMNS)[number], string | number | null>;

function runCondition(seed: number, condition: 'control' | 'intervention') {
  const world = new World(seed);
  if (condition === 'intervention') world.scheduleRain(RAIN_MOVES_BEFORE, 'east');
  const rows: Row[] = [];
  const digests: string[] = [digest(world)];
  while (world.tick < TICKS) {
    world.step();
    if (world.tick < RAIN_MOVES_BEFORE && world.tick % 100 === 0) digests.push(digest(world));
    if (CHECKPOINTS.includes(world.tick)) {
      const census = world.census();
      rows.push({
        seed,
        condition,
        tick: world.tick,
        ...census,
        births: world.births,
        deaths: world.deaths,
        food: world.food.length,
        deepest_living_lineage: world.deepestLineage(),
        east_share: census.alive > 0 ? census.east / census.alive : null,
        crossed_eastward: world.crossings.eastward,
        crossed_westward: world.crossings.westward,
        extinct_at: world.extinctAt,
      });
    }
  }
  return { rows, digests };
}

const cell = (value: string | number | null): string => {
  if (value === null) return '';
  return typeof value === 'number' && !Number.isInteger(value) ? value.toFixed(4) : String(value);
};
const percent = (value: string | number | null): string =>
  typeof value === 'number' ? `${(value * 100).toFixed(1)}%` : 'n/a';

const rows: Row[] = [];
const comparison: Record<string, string | number>[] = [];
const exceptions: string[] = [];
let mismatch = false;

for (const seed of SEEDS) {
  const control = runCondition(seed, 'control');
  const moved = runCondition(seed, 'intervention');
  rows.push(...control.rows, ...moved.rows);

  const matched = control.digests.every((value, i) => value === moved.digests[i]);
  if (!matched) mismatch = true;

  for (const i of [1, 2]) {
    const c = control.rows[i];
    const m = moved.rows[i];
    const bothDefined = typeof c.east_share === 'number' && typeof m.east_share === 'number';
    const difference = bothDefined ? (m.east_share as number) - (c.east_share as number) : null;
    if (difference === null) exceptions.push(`Seed ${seed}, tick ${c.tick}: share undefined, a world is extinct.`);
    else if (difference <= 0) exceptions.push(`Seed ${seed}, tick ${c.tick}: east share did not rise.`);
    comparison.push({
      seed,
      tick: c.tick as number,
      'matched to 1800': matched ? 'yes' : 'NO',
      'east share, control': percent(c.east_share),
      'east share, rain moved': percent(m.east_share),
      'difference (points)': difference === null ? 'n/a' : (difference * 100).toFixed(1),
      // First eastward crossings after the rain moved: a claim about individuals, not shares.
      'crossed east since 1800, control':
        (c.crossed_eastward as number) - (control.rows[0].crossed_eastward as number),
      'crossed east since 1800, moved':
        (m.crossed_eastward as number) - (moved.rows[0].crossed_eastward as number),
    });
  }
}

const csv = [COLUMNS.join(','), ...rows.map((row) => COLUMNS.map((c) => cell(row[c])).join(','))].join('\n');
mkdirSync('experiment-output', { recursive: true });
writeFileSync('experiment-output/results.csv', `${csv}\n`);

console.log(csv);
console.log('\nEast bank share of all living creatures, per matched pair');
console.table(comparison);
console.log(exceptions.length > 0 ? `Exceptions:\n${exceptions.join('\n')}` : 'No exceptions in these pairs.');
console.log('\nThe share can move through births, deaths or migration. None of them alone shows better inherited skill.');
if (mismatch) {
  console.error('A pair diverged before the rain moved. The comparison is not valid.');
  process.exitCode = 1;
}
