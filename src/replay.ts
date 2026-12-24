import type { Pick } from './controller';
import { RULES_VERSION, type Bank } from './sim/config';
import { digest } from './sim/digest';
import type { RainChange, World } from './sim/world';

/**
 * A replay link stores inputs, never creatures: seed, rules version, rain changes with their
 * exact ticks, and the tick to stop at. Everything else is computed again on arrival.
 */
export interface Replay {
  seed: number;
  rain: RainChange[];
  tick: number;
  pick: Pick | null;
  /** Fingerprint of the main world at `tick`. Reveals an engine that computes differently. */
  check: string;
}

export type ReplayResult = { ok: true; replay: Replay } | { ok: false; reason: string };

/** Thirty simulated minutes. Keeps the longest accepted replay to seconds of work. */
export const MAX_REPLAY_TICK = 54_000;
const MAX_CHANGES = 100;
const MAX_LENGTH = 1_200;
const MAX_ID = 1_000_000;
const KEYS = ['replay', 'seed', 'rain', 'tick', 'pick', 'check'];

export const fingerprint = (world: World): string => digest(world).slice(0, 8);

export function encodeReplay(replay: Replay): string {
  const parts = [`replay=${RULES_VERSION}`, `seed=${replay.seed}`];
  if (replay.rain.length > 0) {
    parts.push(`rain=${replay.rain.map((c) => `${c.tick}${c.destination[0]}`).join('.')}`);
  }
  parts.push(`tick=${replay.tick}`);
  if (replay.pick) parts.push(`pick=${replay.pick.id}${replay.pick.reference ? 'r' : ''}`);
  parts.push(`check=${replay.check}`);
  return `#${parts.join('&')}`;
}

export const isReplay = (fragment: string): boolean => fragment.startsWith('#replay=');

/** Accepts only what `encodeReplay` can produce, within bounds. Runs before any simulation. */
export function decodeReplay(fragment: string): ReplayResult {
  const fail = (reason: string): ReplayResult => ({ ok: false, reason });
  if (fragment.length > MAX_LENGTH) return fail('The link is too long.');

  const fields = new Map<string, string>();
  for (const part of fragment.slice(1).split('&')) {
    const at = part.indexOf('=');
    const key = part.slice(0, at);
    if (at < 0 || !KEYS.includes(key) || fields.has(key)) return fail('The link is damaged.');
    fields.set(key, part.slice(at + 1));
  }
  const whole = (text: string | undefined, max: number): number | null =>
    text !== undefined && /^(0|[1-9]\d{0,9})$/.test(text) && Number(text) <= max ? Number(text) : null;

  const version = whole(fields.get('replay'), 9_999);
  if (version === null) return fail('The link is damaged.');
  if (version !== RULES_VERSION) {
    return fail(`The link was made with version ${version} of the rules. This page runs version ${RULES_VERSION}.`);
  }
  const seed = whole(fields.get('seed'), 0xffffffff);
  if (seed === null) return fail('The seed in the link is not valid.');
  const tick = whole(fields.get('tick'), MAX_REPLAY_TICK);
  if (tick === null) return fail('The time in the link is missing or too long to replay.');

  const rain: RainChange[] = [];
  if (fields.has('rain')) {
    const entries = fields.get('rain')!.split('.');
    if (entries.length > MAX_CHANGES) return fail('The link has too many rain changes.');
    let current: Bank = 'west';
    for (const entry of entries) {
      const at = whole(entry.slice(0, -1), tick + 1);
      const destination = ({ w: 'west', e: 'east' } as const)[entry.slice(-1)];
      // A change queued while paused applies on the next tick, hence tick + 1.
      const ordered = at !== null && at > (rain.at(-1)?.tick ?? 0);
      if (!ordered || !destination || destination === current) {
        return fail('The rain changes in the link are not valid.');
      }
      rain.push({ tick: at, destination });
      current = destination;
    }
  }

  let pick: Replay['pick'] = null;
  if (fields.has('pick')) {
    const text = fields.get('pick')!;
    const reference = text.endsWith('r');
    const id = whole(reference ? text.slice(0, -1) : text, MAX_ID);
    if (!id || (reference && rain.length === 0)) return fail('The selected creature in the link is not valid.');
    pick = { id, reference };
  }
  const check = fields.get('check');
  if (check === undefined || !/^[0-9a-f]{8}$/.test(check)) return fail('The link is damaged.');
  return { ok: true, replay: { seed, rain, tick, pick, check } };
}
