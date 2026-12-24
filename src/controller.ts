import { DEFAULT_CONFIG, type Bank, type SimConfig } from './sim/config';
import { World, type Creature, type RainChange } from './sim/world';

export type Speed = 1 | 4 | 16;

export interface Selection {
  creature: Creature;
  /** The world this creature lives in: the main one or its twin. */
  world: World;
  /** Null while alive. Afterwards `creature` holds the final reading. */
  diedAt: number | null;
  /** The creature and all of its descendants, dead or alive. */
  line: Set<number>;
}

/** A creature ID, and whether it was picked in the valley where the rain stayed. */
export interface Pick {
  id: number;
  reference: boolean;
}

/** Longest stretch of real time one frame may try to catch up on. */
const MAX_FRAME_MS = 250;
/** Work budget per frame. Past it the world runs slower than real time instead of freezing. */
const STEP_BUDGET_MS = 14;

/** Turns wall time and user commands into whole simulation ticks. Holds no rules of its own. */
export class Controller {
  world: World;
  /**
   * The same valley if the rain had never moved. Split off just before the first change,
   * then advanced tick for tick beside the main world.
   */
  twin: World | null = null;
  playing = true;
  speed: Speed = 1;
  selection: Selection | null = null;
  /** Called after every tick of either world, for cosmetic effects and notes. */
  onTick: (world: World) => void = () => {};
  onReset: (world: World) => void = () => {};
  onTwin: (twin: World | null) => void = () => {};
  /** Called when a recorded run reaches its last tick and pauses there. */
  onScriptEnd: () => void = () => {};

  private backlogMs = 0;
  /** Rain changes still to come when a recorded run plays again. */
  private script: RainChange[] = [];
  private stopAt: number | null = null;
  /** A creature to select as soon as the recorded run reaches its birth. */
  private awaited: Pick | null = null;

  constructor(
    seed: number,
    private readonly config: SimConfig = DEFAULT_CONFIG,
    private readonly now: () => number = () => performance.now(),
  ) {
    this.world = new World(seed, config);
  }

  /** Position between the last two ticks to draw, in [0, 1]. */
  get blend(): number {
    return this.playing ? Math.min(1, this.backlogMs / this.tickMs) : 1;
  }

  private get tickMs(): number {
    return 1000 / this.config.ticksPerSecond;
  }

  /** True once every world on show has died out. */
  get over(): boolean {
    return this.world.extinctAt !== null && (this.twin === null || this.twin.extinctAt !== null);
  }

  /** Advances by elapsed real time. Returns the number of ticks processed. */
  advance(elapsedMs: number): number {
    if (!this.playing) return 0;
    this.backlogMs += Math.min(MAX_FRAME_MS, Math.max(0, elapsedMs)) * this.speed;
    const started = this.now();
    let ticks = 0;
    while (this.playing && this.backlogMs >= this.tickMs) {
      this.backlogMs -= this.tickMs;
      this.tickOnce();
      ticks++;
      if (this.now() - started > STEP_BUDGET_MS) {
        this.backlogMs = Math.min(this.backlogMs, this.tickMs);
        break;
      }
    }
    return ticks;
  }

  play(): void {
    if (!this.over) this.playing = true;
  }

  pause(): void {
    this.playing = false;
    this.backlogMs = 0;
  }

  togglePlay(): void {
    if (this.playing) this.pause();
    else this.play();
  }

  /** One tick, only while paused. */
  stepOnce(): void {
    if (!this.playing && !this.over) this.tickOnce();
  }

  /** The tick a recorded run is heading for, or null when nothing is being replayed. */
  get replayingTo(): number | null {
    return this.stopAt;
  }

  /** A visitor's own change ends a recorded run that is still playing. */
  moveRain(destination: Bank): void {
    this.endScript();
    this.applyRain(destination);
  }

  private applyRain(destination: Bank): void {
    const splitting = this.twin === null;
    if (splitting) this.twin = this.world.fork();
    this.world.queueRain(destination);
    const { rain, upcomingRain, rainLog } = this.world;
    // Opposite clicks before the next tick cancel out, and so does the split.
    if (rainLog.length === 0 && upcomingRain === rain) {
      if (this.selection?.world === this.twin) this.selection = null;
      this.twin = null;
      this.onTwin(null);
    } else if (splitting) this.onTwin(this.twin);
  }

  select(id: number | null, world: World = this.world): void {
    this.awaited = null;
    const alive = id === null ? undefined : world.find(id);
    const death = alive ? undefined : world.recentDeaths.find((d) => d.creature.id === id);
    const creature = alive ?? death?.creature;
    this.selection = creature
      ? { creature, world, diedAt: death?.tick ?? null, line: lineOf(creature.id, world) }
      : null;
  }

  /** The oldest living descendant of the selected creature. */
  livingDescendant(): Creature | null {
    const { selection } = this;
    if (!selection) return null;
    const { creature, line, world } = selection;
    return world.creatures.find((c) => c.id !== creature.id && line.has(c.id)) ?? null;
  }

  /** Steps through living creatures in ID order, so selection also works from the keyboard. */
  selectNext(): void {
    const world = this.selection?.world ?? this.world;
    if (world.creatures.length === 0) return;
    const current = this.selection?.creature.id ?? 0;
    const next = world.creatures.find((c) => c.id > current) ?? world.creatures[0];
    this.select(next.id, world);
  }

  reset(seed: number): void {
    this.world = new World(seed, this.config);
    this.twin = null;
    this.selection = null;
    this.backlogMs = 0;
    this.endScript();
    this.playing = true;
    this.onReset(this.world);
  }

  /**
   * Plays a recorded run from its start and pauses on its last tick. Rain changes apply at their
   * recorded ticks. `pick` is selected once it is born, and `founderId` stands in until then.
   */
  replay(run: { seed: number; rain: readonly RainChange[]; tick: number; pick: Pick | null }, founderId: number | null = null): void {
    this.reset(run.seed);
    this.script = run.rain.slice();
    this.stopAt = run.tick;
    if (founderId !== null) this.select(founderId);
    this.awaited = run.pick;
    this.meetAwaited();
    if (run.tick === 0) this.finishScript();
  }

  private endScript(): void {
    this.script = [];
    this.stopAt = null;
    this.awaited = null;
  }

  private finishScript(): void {
    // A change made while the original was paused is still waiting for the following tick.
    const pending = this.script[0]?.tick === this.world.tick + 1 ? this.script[0].destination : null;
    this.endScript();
    if (pending) this.applyRain(pending);
    this.pause();
    this.onScriptEnd();
  }

  private meetAwaited(): void {
    const { awaited, twin, world } = this;
    const home = awaited?.reference ? twin : world;
    if (!awaited || !home) return;
    const { id } = awaited;
    if (home.find(id) || home.recentDeaths.some((d) => d.creature.id === id)) this.select(id, home);
  }

  private tickOnce(): void {
    if (this.script[0]?.tick === this.world.tick + 1) this.applyRain(this.script.shift()!.destination);
    this.world.step();
    this.twin?.step();
    const { selection, world, twin } = this;
    if (selection && selection.diedAt === null) {
      const death = selection.world.recentDeaths.findLast((d) => d.creature.id === selection.creature.id);
      if (death) selection.diedAt = death.tick;
    }
    for (const child of selection?.world.newborns ?? []) {
      if (selection!.line.has(child.parentId!)) selection!.line.add(child.id);
    }
    this.meetAwaited();
    if (this.over) this.pause();
    this.onTick(world);
    if (twin) this.onTick(twin);
    if (world.tick === this.stopAt) this.finishScript();
  }
}

/** Parents always have lower IDs than their children, so one ordered pass finds every descendant. */
function lineOf(id: number, world: World): Set<number> {
  const line = new Set([id]);
  const known = [...world.recentDeaths.map((d) => d.creature), ...world.creatures];
  for (const c of known.sort((a, b) => a.id - b.id)) {
    if (c.parentId !== null && line.has(c.parentId)) line.add(c.id);
  }
  return line;
}
