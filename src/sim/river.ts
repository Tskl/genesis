import type { Bank, SimConfig } from './config';
import { sin } from './math';

export type Place = Bank | 'river';

/** The one definition of the river. Movement cost, food placement and artwork all call it. */
export function riverCenter(config: SimConfig, y: number): number {
  const { centerX, amplitude, wavelength } = config.river;
  return centerX + amplitude * sin(y / wavelength);
}

export function isWater(config: SimConfig, x: number, y: number): boolean {
  return Math.abs(x - riverCenter(config, y)) < config.river.halfWidth;
}

export function placeOf(config: SimConfig, x: number, y: number): Place {
  if (isWater(config, x, y)) return 'river';
  return x < riverCenter(config, y) ? 'west' : 'east';
}

/** Maps a fraction in [0, 1) to an x on the dry ground of one bank. */
export function dryX(config: SimConfig, bank: Bank, y: number, fraction: number): number {
  const center = riverCenter(config, y);
  if (bank === 'west') return fraction * (center - config.river.halfWidth);
  const start = center + config.river.halfWidth;
  return start + fraction * (config.world.width - start);
}
