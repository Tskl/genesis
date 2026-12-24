import type { Bank } from './sim/config';
import type { World } from './sim/world';
import { familyName } from './names';
import { countByFamily } from './story';

export const seconds = (tick: number, perSecond: number): string => `${(tick / perSecond).toFixed(1)} s`;

/** Families are matched by founder ID. It stays the same in both valleys after they diverge. */
export const countFamily = (world: World, founderId: number): number =>
  world.creatures.filter((c) => c.founderId === founderId).length;

/** The large figure under a map, and what it counts. */
export function headline(world: World, founderId: number | null): { value: string; label: string } {
  if (founderId !== null) {
    return { value: String(countFamily(world, founderId)), label: `living in the ${familyName(founderId)} family` };
  }
  const { alive, east } = world.census();
  if (alive === 0) return { value: '—', label: 'on the east bank, no creatures left' };
  return { value: `${Math.round((east / alive) * 100)}%`, label: `on the east bank, ${east} of ${alive}` };
}

/** One sentence comparing the changed valley with the reference, from live counts only. */
export function compareSentence(here: World, reference: World, founderId: number | null): string {
  const stayed = `where the rain stayed ${reference.rain}`;
  if (here.tick === reference.tick && here.rainLog.length === 0) return 'Both valleys are still identical.';
  if (founderId === null) {
    const share = (world: World): string => {
      const { alive, east } = world.census();
      return alive === 0 ? 'nobody is left' : `${east} of ${alive} live on the east bank`;
    };
    return `Here ${share(here)}. ${capital(stayed)}, ${share(reference)}.`;
  }
  const name = familyName(founderId);
  const a = countFamily(here, founderId);
  const b = countFamily(reference, founderId);
  const members = (n: number): string => `${n} living ${n === 1 ? 'member' : 'members'}`;
  if (a === 0 && b === 0) return `${name} has died out in both valleys.`;
  if (a === 0) return `${name} has died out here and has ${members(b)} ${stayed}.`;
  if (b === 0) return `${name} has ${members(a)} here and has died out ${stayed}.`;
  if (a === b) return `${name} has ${members(a)} in each valley.`;
  return `${name} has ${members(a)} here and ${b} ${stayed}.`;
}

/** The complete census of one valley, as text. */
export function describeCensus(world: World): string {
  const { alive, west, river, east } = world.census();
  const families = countByFamily(world).size;
  return `${alive} alive: ${west} west, ${river} in the river, ${east} east. ` +
    `${world.births} births, ${world.deaths} deaths, ${families} ${families === 1 ? 'family' : 'families'}.`;
}

/** What the weather has done in one world. */
export function describeRain(world: World, perSecond: number): string {
  const next: Bank = world.upcomingRain;
  if (next !== world.rain) return `Rain moves ${next} on the next tick`;
  const last = world.rainLog.at(-1);
  if (!last) return `Rain on the ${world.rain} bank`;
  const when = seconds(last.tick, perSecond);
  return world.rainLog.length === 1
    ? `Rain moved ${last.destination} at ${when}`
    : `Rain moved ${world.rainLog.length} times, last ${last.destination} at ${when}`;
}

const capital = (text: string): string => text[0].toUpperCase() + text.slice(1);
