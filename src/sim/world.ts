import { GENOME_LENGTH, INPUTS, OUTPUTS, mutatedCopy, randomGenome, think, type Genome } from './brain';
import { DEFAULT_CONFIG, type Bank, type SimConfig } from './config';
import { cos, sin, tan } from './math';
import { createStream, shuffle, type Rng } from './rng';
import { dryX, isWater, placeOf } from './river';

export interface Creature {
  readonly id: number;
  readonly founderId: number;
  readonly parentId: number | null;
  /** Number of births between this creature and its founder. */
  readonly depth: number;
  readonly bornAt: number;
  readonly genome: Genome;
  x: number;
  y: number;
  /** Radians. 0 faces east. Positive turns are clockwise on screen because y grows downward. */
  heading: number;
  energy: number;
  age: number;
  foodEaten: number;
  childIds: number[];

  // What happened during the latest tick. Read by the view, never by the rules.
  prevX: number;
  prevY: number;
  prevHeading: number;
  /** left, forward, right, water left, water right, water below, energy / 100 */
  inputs: Float64Array;
  /** steering and throttle signal, both in (-1, 1) */
  outputs: Float64Array;
  speed: number;
  lastDrain: number;
  lastGain: number;

  // Observation of crossings between dry banks. Never read by the rules.
  lastDryBank: Bank | null;
  crossedEast: boolean;
  crossedWest: boolean;
}

export interface CreatureSpec {
  x: number;
  y: number;
  heading: number;
  energy: number;
  genome?: Genome;
}

export interface Fruit {
  readonly id: number;
  readonly x: number;
  readonly y: number;
}

export interface RainChange {
  tick: number;
  destination: Bank;
}

export interface Census {
  alive: number;
  west: number;
  river: number;
  east: number;
}

export interface Sample extends Census {
  tick: number;
  births: number;
  deaths: number;
}

export interface DeathRecord {
  tick: number;
  creature: Creature;
}

export const throttleOf = (outputs: ArrayLike<number>): number => (outputs[1] + 1) / 2;

export class World {
  readonly config: SimConfig;
  readonly seed: number;

  tick = 0;
  rain: Bank;
  creatures: Creature[] = [];
  /** Always in ascending ID order. */
  food: Fruit[] = [];

  /** Creatures placed at tick 0. */
  initial = 0;
  births = 0;
  deaths = 0;
  /** Unique IDs seen on one dry bank and later on the opposite one. */
  crossings = { eastward: 0, westward: 0 };
  extinctAt: number | null = null;

  readonly rainLog: RainChange[] = [];
  readonly history: Sample[] = [];
  readonly recentDeaths: DeathRecord[] = [];
  /** Creatures born during the latest tick. */
  newborns: Creature[] = [];

  private scheduled: RainChange[] = [];
  private nextCreatureId = 1;
  private nextFruitId = 1;
  /** Founders, mutation and newborn headings. */
  private readonly life: Rng;
  private readonly foodStream: Rng;
  private readonly order: Rng;

  constructor(seed: number, config: SimConfig = DEFAULT_CONFIG) {
    this.seed = seed;
    this.config = config;
    this.rain = config.initialRain;
    this.life = createStream(seed, 'life');
    this.foodStream = createStream(seed, 'food');
    this.order = createStream(seed, 'order');

    const { width, height } = config.world;
    for (let i = 0; i < config.population.founders; i++) {
      this.addFounder({
        x: this.life.range(0, width),
        y: this.life.range(0, height),
        heading: this.life.range(-Math.PI, Math.PI),
        energy: this.life.range(config.energy.startMin, config.energy.startMax),
        genome: randomGenome(this.life, config),
      });
    }
    for (let i = 0; i < config.food.initial; i++) this.foodOpportunity();
    if (this.creatures.length > 0) this.sample();
  }

  /** Places a creature with no parent. Used for the initial population and for test fixtures. */
  addFounder(spec: CreatureSpec): Creature {
    const id = this.nextCreatureId++;
    const creature = this.createCreature(id, id, null, 0, {
      ...spec,
      genome: spec.genome ?? new Float64Array(GENOME_LENGTH),
    });
    this.creatures.push(creature);
    this.initial++;
    return creature;
  }

  addFruit(x: number, y: number): Fruit {
    const fruit = { id: this.nextFruitId++, x, y };
    this.food.push(fruit);
    return fruit;
  }

  /** Rain destination once everything queued for the next tick has been applied. */
  get upcomingRain(): Bank {
    let rain = this.rain;
    for (const change of this.scheduled) {
      if (change.tick <= this.tick + 1) rain = change.destination;
    }
    return rain;
  }

  /** Queues a change for the next tick. Opposite clicks before that tick cancel out. */
  queueRain(destination: Bank): void {
    const next = this.tick + 1;
    this.scheduled = this.scheduled.filter((change) => change.tick > next);
    if (destination !== this.rain) this.scheduleRain(next, destination);
  }

  /** Schedules a change before the given tick is processed. */
  scheduleRain(tick: number, destination: Bank): void {
    if (tick <= this.tick) throw new RangeError(`Tick ${tick} has already been processed`);
    this.scheduled.push({ tick, destination });
    this.scheduled.sort((a, b) => a.tick - b.tick);
  }

  step(): void {
    this.tick++;

    // 1. Interventions, then the food opportunity.
    this.applyRain();
    if (this.tick % this.config.food.spawnEveryTicks === 0) this.foodOpportunity();

    // 2-3. Each creature senses, moves, pays, then dies or eats, in a fresh random order.
    const order = shuffle(this.creatures.slice(), this.order);
    const survivors: Creature[] = [];
    const dead = new Set<number>();
    for (const creature of order) {
      this.act(creature);
      if (creature.energy <= 0) {
        dead.add(creature.id);
        this.recordDeath(creature);
        continue;
      }
      this.eat(creature);
      this.observeCrossing(creature);
      survivors.push(creature);
    }
    if (dead.size > 0) this.creatures = this.creatures.filter((c) => !dead.has(c.id));

    // 4. Births, in the same random order so a full world does not favor older IDs.
    this.newborns = [];
    for (const parent of survivors) this.reproduce(parent);
    this.creatures.push(...this.newborns);

    // 5. Bookkeeping.
    if (this.creatures.length === 0 && this.initial > 0 && this.extinctAt === null) {
      this.extinctAt = this.tick;
    }
    if (this.tick % this.config.ticksPerSecond === 0) this.sample();
  }

  census(): Census {
    const census: Census = { alive: this.creatures.length, west: 0, river: 0, east: 0 };
    for (const c of this.creatures) census[placeOf(this.config, c.x, c.y)]++;
    return census;
  }

  find(id: number): Creature | undefined {
    return this.creatures.find((c) => c.id === id);
  }

  /** Depth of the longest surviving line of descent, or null when nothing is alive. */
  deepestLineage(): number | null {
    if (this.creatures.length === 0) return null;
    return this.creatures.reduce((deepest, c) => Math.max(deepest, c.depth), 0);
  }

  /**
   * An independent copy with the same past and the same random future.
   * Genomes are shared because nothing ever writes to them after birth.
   */
  fork(): World {
    const copyCreature = (c: Creature): Creature => ({
      ...c,
      childIds: c.childIds.slice(),
      inputs: c.inputs.slice(),
      outputs: c.outputs.slice(),
    });
    return Object.assign(Object.create(World.prototype) as World, this, {
      creatures: this.creatures.map(copyCreature),
      food: this.food.slice(),
      crossings: { ...this.crossings },
      rainLog: this.rainLog.slice(),
      history: this.history.slice(),
      recentDeaths: this.recentDeaths.slice(),
      newborns: [],
      scheduled: this.scheduled.slice(),
      life: this.life.clone(),
      foodStream: this.foodStream.clone(),
      order: this.order.clone(),
    });
  }

  /** Internal counters and stream positions, exposed for the state digest only. */
  internals(): number[] {
    return [
      this.nextCreatureId,
      this.nextFruitId,
      this.life.peek(),
      this.foodStream.peek(),
      this.order.peek(),
    ];
  }

  private createCreature(
    id: number,
    founderId: number,
    parentId: number | null,
    depth: number,
    spec: Required<CreatureSpec>,
  ): Creature {
    const place = placeOf(this.config, spec.x, spec.y);
    return {
      id,
      founderId,
      parentId,
      depth,
      bornAt: this.tick,
      genome: spec.genome,
      x: spec.x,
      y: spec.y,
      heading: spec.heading,
      energy: spec.energy,
      age: 0,
      foodEaten: 0,
      childIds: [],
      prevX: spec.x,
      prevY: spec.y,
      prevHeading: spec.heading,
      inputs: new Float64Array(INPUTS),
      outputs: new Float64Array(OUTPUTS),
      speed: 0,
      lastDrain: 0,
      lastGain: 0,
      lastDryBank: place === 'river' ? null : place,
      crossedEast: false,
      crossedWest: false,
    };
  }

  private applyRain(): void {
    while (this.scheduled.length > 0 && this.scheduled[0].tick <= this.tick) {
      const { destination } = this.scheduled.shift()!;
      if (destination === this.rain) continue;
      this.rain = destination;
      this.rainLog.push({ tick: this.tick, destination });
    }
  }

  /** Always consumes three draws, even at the cap, so later fruit stay comparable across runs. */
  private foodOpportunity(): void {
    const { cap, rainyShare } = this.config.food;
    const y = this.foodStream.next() * this.config.world.height;
    const bankDraw = this.foodStream.next();
    const fraction = this.foodStream.next();
    if (this.food.length >= cap) return;
    const westShare = this.rain === 'west' ? rainyShare : 1 - rainyShare;
    const bank: Bank = bankDraw < westShare ? 'west' : 'east';
    this.addFruit(dryX(this.config, bank, y, fraction), y);
  }

  private act(c: Creature): void {
    const { motion, drain, ticksPerSecond } = this.config;
    const dt = 1 / ticksPerSecond;
    c.prevX = c.x;
    c.prevY = c.y;
    c.prevHeading = c.heading;
    c.age++;

    sense(c, this.food, this.config, c.inputs);
    think(c.genome, c.inputs, c.outputs);

    const wet = c.inputs[5];
    const throttle = throttleOf(c.outputs);
    c.heading += motion.turnRate * c.outputs[0] * dt;
    c.speed =
      (motion.baseSpeed + motion.throttleSpeed * throttle) * (wet ? motion.waterSpeedFactor : 1);
    c.x += cos(c.heading) * c.speed * dt;
    c.y += sin(c.heading) * c.speed * dt;
    reflect(c, this.config);

    c.lastDrain = (drain.base + drain.throttleSquared * throttle * throttle + drain.water * wet) * dt;
    c.energy -= c.lastDrain;
    c.lastGain = 0;
  }

  private eat(c: Creature): void {
    const { eatRadius, energy } = this.config.food;
    let nearest = -1;
    let best = Infinity;
    // Food is in ID order, so a strict comparison resolves ties in favor of the lower ID.
    for (let i = 0; i < this.food.length; i++) {
      const dx = this.food[i].x - c.x;
      const dy = this.food[i].y - c.y;
      const d2 = dx * dx + dy * dy;
      if (d2 <= eatRadius * eatRadius && d2 < best) {
        best = d2;
        nearest = i;
      }
    }
    if (nearest < 0) return;
    this.food.splice(nearest, 1);
    const before = c.energy;
    c.energy = Math.min(this.config.energy.max, c.energy + energy);
    c.lastGain = c.energy - before;
    c.foodEaten++;
  }

  private reproduce(parent: Creature): void {
    const { birth, population } = this.config;
    if (parent.energy < birth.threshold) return;
    if (this.creatures.length + this.newborns.length >= population.cap) return;
    const share = (parent.energy - birth.cost) / 2;
    parent.energy = share;
    const genome = mutatedCopy(parent.genome, this.life, this.config);
    const child = this.createCreature(
      this.nextCreatureId++,
      parent.founderId,
      parent.id,
      parent.depth + 1,
      {
        x: parent.x,
        y: parent.y,
        heading: this.life.range(-Math.PI, Math.PI),
        energy: share,
        genome,
      },
    );
    parent.childIds.push(child.id);
    this.newborns.push(child);
    this.births++;
  }

  private recordDeath(creature: Creature): void {
    this.deaths++;
    this.recentDeaths.push({ tick: this.tick, creature });
    if (this.recentDeaths.length > this.config.memory.deathRecords) this.recentDeaths.shift();
  }

  private observeCrossing(c: Creature): void {
    const place = placeOf(this.config, c.x, c.y);
    if (place === 'river') return;
    if (c.lastDryBank === 'west' && place === 'east' && !c.crossedEast) {
      c.crossedEast = true;
      this.crossings.eastward++;
    }
    if (c.lastDryBank === 'east' && place === 'west' && !c.crossedWest) {
      c.crossedWest = true;
      this.crossings.westward++;
    }
    c.lastDryBank = place;
  }

  private sample(): void {
    this.history.push({
      tick: this.tick,
      births: this.births,
      deaths: this.deaths,
      ...this.census(),
    });
    if (this.history.length > this.config.memory.historySamples) this.history.shift();
  }
}

/** The angle is the same for a whole run, so its slow tangent is worked out once. */
const slopes = new Map<number, number>();
function slopeOf(angle: number): number {
  let slope = slopes.get(angle);
  if (slope === undefined) slopes.set(angle, (slope = tan(angle)));
  return slope;
}

/** Fills `out` with the seven observations. Reads the world and changes nothing in it. */
export function sense(
  body: { x: number; y: number; heading: number; energy: number },
  food: readonly Fruit[],
  config: SimConfig,
  out: Float64Array,
): void {
  const { range, sectorHalfAngle, probeForward, probeSide } = config.senses;
  const dirX = cos(body.heading);
  const dirY = sin(body.heading);
  const slope = slopeOf(sectorHalfAngle);

  let left = 0;
  let forward = 0;
  let right = 0;
  for (const fruit of food) {
    const dx = fruit.x - body.x;
    const dy = fruit.y - body.y;
    const d2 = dx * dx + dy * dy;
    if (d2 >= range * range) continue;
    const ahead = dx * dirX + dy * dirY;
    if (ahead < 0) continue;
    const side = dy * dirX - dx * dirY; // positive on the creature's right
    const strength = 1 - Math.sqrt(d2) / range;
    if (Math.abs(side) <= ahead * slope) forward = Math.max(forward, strength);
    else if (side < 0) left = Math.max(left, strength);
    else right = Math.max(right, strength);
  }

  const aheadX = body.x + dirX * probeForward;
  const aheadY = body.y + dirY * probeForward;
  out[0] = left;
  out[1] = forward;
  out[2] = right;
  out[3] = isWater(config, aheadX + dirY * probeSide, aheadY - dirX * probeSide) ? 1 : 0;
  out[4] = isWater(config, aheadX - dirY * probeSide, aheadY + dirX * probeSide) ? 1 : 0;
  out[5] = isWater(config, body.x, body.y) ? 1 : 0;
  out[6] = body.energy / 100;
}

/** Folds a position back inside the world and mirrors the heading. */
export function reflect(
  body: { x: number; y: number; heading: number },
  config: SimConfig,
): void {
  const { width, height } = config.world;
  if (body.x < 0 || body.x > width) {
    body.x = body.x < 0 ? -body.x : 2 * width - body.x;
    body.heading = Math.PI - body.heading;
  }
  if (body.y < 0 || body.y > height) {
    body.y = body.y < 0 ? -body.y : 2 * height - body.y;
    body.heading = -body.heading;
  }
  // Keep the angle in [-pi, pi) so it cannot grow without bound.
  const turn = 2 * Math.PI;
  body.heading -= turn * Math.floor((body.heading + Math.PI) / turn);
}
