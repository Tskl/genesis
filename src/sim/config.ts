export type Bank = 'west' | 'east';

export interface SimConfig {
  world: { width: number; height: number };
  ticksPerSecond: number;
  population: { founders: number; cap: number };
  river: { centerX: number; amplitude: number; wavelength: number; halfWidth: number };
  food: {
    initial: number;
    cap: number;
    spawnEveryTicks: number;
    energy: number;
    eatRadius: number;
    /** Probability that a new fruit lands on the bank where it rains. */
    rainyShare: number;
  };
  initialRain: Bank;
  energy: { startMin: number; startMax: number; max: number };
  birth: { threshold: number; cost: number };
  mutation: { probability: number; amount: number; limit: number };
  brain: { initialLimit: number };
  senses: { range: number; sectorHalfAngle: number; probeForward: number; probeSide: number };
  motion: { turnRate: number; baseSpeed: number; throttleSpeed: number; waterSpeedFactor: number };
  drain: { base: number; throttleSquared: number; water: number };
  /** Bounds on what the world remembers. They never feed back into behavior. */
  memory: { historySamples: number; deathRecords: number };
}

export const DEFAULT_SEED = 42;

/** Raise this whenever a change to the rules or defaults alters outcomes. Replay links carry it. */
export const RULES_VERSION = 1;

/** Shared by the app, the tests and the headless experiment. */
export const DEFAULT_CONFIG: SimConfig = {
  world: { width: 960, height: 540 },
  ticksPerSecond: 30,
  population: { founders: 72, cap: 220 },
  river: { centerX: 480, amplitude: 70, wavelength: 80, halfWidth: 58 },
  food: { initial: 180, cap: 220, spawnEveryTicks: 4, energy: 20, eatRadius: 8, rainyShare: 0.8 },
  initialRain: 'west',
  energy: { startMin: 50, startMax: 76, max: 120 },
  birth: { threshold: 94, cost: 4 },
  mutation: { probability: 0.12, amount: 0.2, limit: 3 },
  brain: { initialLimit: 0.9 },
  senses: { range: 90, sectorHalfAngle: Math.PI / 6, probeForward: 22, probeSide: 16 },
  motion: { turnRate: 2.6, baseSpeed: 8, throttleSpeed: 47, waterSpeedFactor: 0.55 },
  drain: { base: 1.6, throttleSquared: 1.6, water: 0.5 },
  memory: { historySamples: 900, deathRecords: 256 },
};
