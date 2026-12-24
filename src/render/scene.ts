import type { Controller } from '../controller';
import { DEFAULT_CONFIG as config, type Bank } from '../sim/config';
import { isWater, riverCenter } from '../sim/river';
import { createStream } from '../sim/rng';
import type { Creature, World } from '../sim/world';
import type { Camera } from './camera';
import { drawCreature, drawFruit } from './creature';
import { Land } from './land';
import { INK, familyStyle } from './palette';
import { createLayer, paintPlants, type Terrain } from './terrain';
import { OVERVIEW, lookAt, matrix, worldToBox, type Viewport } from './viewport';

const { width: W, height: H } = config.world;
const TAU = Math.PI * 2;
const RING_SECONDS = 0.9;
const TRAIL_EVERY = 3;
const TRAIL_POINTS = 130;
const CLOUD_Y = 92;
/** Plants change slowly, so repainting them this often is plenty at any speed. */
const PLANT_REPAINT_MS = 400;
/** Beyond this many pixels per map, sharper drawing costs more than it shows. */
const MAX_PIXELS = 2_600_000;

interface Ring { x: number; y: number; bornAt: number }
interface Droplet { x: number; y: number; delay: number }
/** A short mark on the water, at a fixed distance from the middle of the river. */
interface Ripple { offset: number; start: number; pace: number; length: number }

const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
const bankMiddle = (bank: Bank): number => (bank === 'west' ? 215 : 745);

const CLOUD = new Path2D('M-44 24A19 19 0 0 1 -42 -13A25 25 0 0 1 3 -26A21 21 0 0 1 38 -10A17.5 17.5 0 0 1 43 24Z');

/** Draws one valley. It reads its world and keeps only cosmetic state of its own. */
export class Scene {
  view: Viewport = lookAt(W, H, false, OVERVIEW);
  turned = false;
  reducedMotion = false;
  showTrails = true;
  /** The reference cloud stays where it is, so it shows no grip. */
  draggable = true;
  readonly cloud = { x: bankMiddle('west'), y: CLOUD_Y, held: false, hover: false };

  private readonly ctx: CanvasRenderingContext2D;
  private box = { width: 0, height: 0 };
  private pixelRatio = 1;
  private rings: Ring[] = [];
  private phases = new Map<number, number>();
  /** Recent positions per living creature, as x, y pairs. */
  private trails = new Map<number, number[]>();
  private readonly land = new Land();
  private readonly plants = createLayer();
  private plantsShown = { version: -1, terrain: null as Terrain | null, at: -Infinity };
  private readonly droplets: Droplet[];
  private readonly ripples: Ripple[];

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly controller: Controller,
    private readonly camera: Camera,
    private readonly currentWorld: () => World | null,
    private readonly terrain: () => Terrain,
  ) {
    this.ctx = canvas.getContext('2d')!;
    const rng = createStream(0, 'visuals');
    this.droplets = Array.from({ length: 90 }, () => ({
      x: rng.range(-190, 190), y: rng.next() * H, delay: rng.next(),
    }));
    this.ripples = Array.from({ length: 34 }, () => {
      const offset = rng.range(-50, 50);
      // Water runs faster in the middle than along the banks.
      return { offset, start: rng.next() * H, pace: 24 - 0.3 * Math.abs(offset), length: rng.range(7, 20) };
    });
  }

  noteTick(world: World): void {
    for (const child of world.newborns) {
      this.rings.push({ x: child.x, y: child.y, bornAt: world.tick });
    }
    this.land.noteTick(world);
    if (world.tick % TRAIL_EVERY !== 0) return;
    const trails = new Map<number, number[]>();
    for (const c of world.creatures) {
      const trail = this.trails.get(c.id) ?? [];
      trail.push(c.x, c.y);
      if (trail.length > TRAIL_POINTS * 2) trail.splice(0, 2);
      trails.set(c.id, trail);
    }
    this.trails = trails;
    if (this.phases.size > 600) this.phases.clear();
  }

  reset(world: World): void {
    this.rings = [];
    this.phases.clear();
    this.trails.clear();
    this.land.reset(world);
    Object.assign(this.cloud, { x: bankMiddle(world.rain), y: CLOUD_Y, held: false });
  }

  /** Starts a twin view from exactly what the main view shows. */
  copyFrom(other: Scene, world: World): void {
    this.rings = other.rings.slice();
    this.phases = new Map(other.phases);
    this.trails = new Map([...other.trails].map(([id, trail]) => [id, trail.slice()]));
    this.land.copyFrom(other.land);
    Object.assign(this.cloud, { x: bankMiddle(world.rain), y: CLOUD_Y, held: false });
  }

  resize(): void {
    const { width, height } = this.canvas.getBoundingClientRect();
    this.box = { width, height };
    this.pixelRatio = Math.min(2, window.devicePixelRatio || 1, Math.sqrt(MAX_PIXELS / Math.max(1, width * height)));
    this.canvas.width = Math.max(1, Math.round(width * this.pixelRatio));
    this.canvas.height = Math.max(1, Math.round(height * this.pixelRatio));
  }

  /** The cloud's place in CSS pixels, or null while the camera is too close to use it. */
  cloudBox(): { x: number; y: number; width: number; height: number } | null {
    if (this.camera.pose.zoom > 1.3) return null;
    const { x, y } = worldToBox(this.cloud, this.view);
    const size = this.view.scale * this.enlarge;
    return { x, y, width: 128 * Math.min(size, 1.2), height: 72 * Math.min(size, 1.2) };
  }

  /** Creatures and fruit keep a readable size on small screens. The rules never see this. */
  private get enlarge(): number {
    return Math.max(1, 0.78 / this.view.scale);
  }

  draw(elapsedMs: number): void {
    const world = this.currentWorld();
    this.view = lookAt(this.box.width, this.box.height, this.turned, this.camera.pose);
    if (!world || this.box.width < 40 || this.box.height < 40) return;
    const { ctx } = this;
    const blend = this.controller.blend;
    // Decoration follows simulated time, so pausing the world also stills the water.
    const seconds = (world.tick - 1 + blend) / config.ticksPerSecond;

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    ctx.setTransform(...matrix(this.view, this.pixelRatio));
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, W, H);
    ctx.clip();

    const terrain = this.terrain();
    this.growPlants(terrain);
    ctx.drawImage(terrain.ground, 0, 0, W, H);
    ctx.drawImage(this.plants.canvas, 0, 0, W, H);
    ctx.drawImage(terrain.water, 0, 0, W, H);
    if (!this.reducedMotion) this.drawCurrent(seconds);
    if (this.showTrails) this.drawTrails(world, blend);
    for (const fruit of world.food) drawFruit(ctx, fruit.x, fruit.y, this.enlarge);
    this.drawSenses(world);
    this.drawFamily(world, blend);
    for (const creature of world.creatures) this.drawBody(creature, blend, elapsedMs);
    this.drawRings(world);
    this.drawSelectionRing(world, blend);
    this.drawWeather(world, seconds, elapsedMs);
    ctx.restore();
  }

  positionOf(c: Creature): { x: number; y: number } {
    return this.position(c, this.controller.blend);
  }

  private position(c: Creature, blend: number): { x: number; y: number } {
    return { x: lerp(c.prevX, c.x, blend), y: lerp(c.prevY, c.y, blend) };
  }

  /** Where the selected family has been during the last few seconds. */
  private drawTrails(world: World, blend: number): void {
    const founderId = this.controller.selection?.creature.founderId;
    if (founderId === undefined) return;
    const { ctx } = this;
    const style = familyStyle(founderId);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    // Large families get shorter trails, so the ground stays readable.
    const relatives = world.creatures.filter((c) => c.founderId === founderId).length;
    const kept = Math.round(Math.min(TRAIL_POINTS, Math.max(28, (TRAIL_POINTS * 6) / relatives)));
    ctx.strokeStyle = style.body;
    ctx.lineWidth = 1.4 * this.enlarge;
    const parts = 4;
    for (const c of world.creatures) {
      if (c.founderId !== founderId) continue;
      const trail = this.trails.get(c.id)?.slice(-kept * 2);
      if (!trail) continue;
      const last = trail.length / 2 - 1;
      const head = this.position(c, blend);
      for (let part = 0; part < parts; part++) {
        // Older stretches fade.
        ctx.globalAlpha = 0.12 + 0.15 * part;
        ctx.beginPath();
        for (let i = Math.floor((last * part) / parts); i <= Math.floor((last * (part + 1)) / parts); i++) {
          ctx.lineTo(trail[i * 2], trail[i * 2 + 1]);
        }
        if (part === parts - 1) ctx.lineTo(head.x, head.y);
        ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;
  }

  private growPlants(terrain: Terrain): void {
    const shown = this.plantsShown;
    const now = performance.now();
    if (shown.terrain === terrain) {
      if (shown.version === this.land.version || now - shown.at < PLANT_REPAINT_MS) return;
    }
    paintPlants(this.plants.ctx, terrain.tufts, this.land);
    this.plantsShown = { version: this.land.version, terrain, at: now };
  }

  /** Ripples drift downstream along the bends, and fade in and out as they go. */
  private drawCurrent(seconds: number): void {
    const { ctx } = this;
    ctx.lineCap = 'round';
    ctx.lineWidth = 1.1;
    for (const { offset, start, pace, length } of this.ripples) {
      const travelled = start + seconds * pace;
      const y = (travelled % (H + 40)) - 20;
      const strength = 0.5 + 0.5 * Math.sin(travelled / 26);
      ctx.strokeStyle = `rgb(240 249 245 / ${0.12 + 0.46 * strength})`;
      ctx.beginPath();
      for (let i = 0; i <= 3; i++) {
        const at = y + (length * i) / 3;
        ctx.lineTo(riverCenter(config, at) + offset + Math.sin(i * 1.4 + travelled / 18) * 1.1, at);
      }
      ctx.stroke();
    }
  }

  private drawBody(c: Creature, blend: number, elapsedMs: number): void {
    const { ctx } = this;
    const { x, y } = this.position(c, blend);
    // Take the short way around when the heading wraps or a wall flips it.
    const turn = Math.atan2(Math.sin(c.heading - c.prevHeading), Math.cos(c.heading - c.prevHeading));
    const heading = Math.abs(turn) > 0.5 ? c.heading : c.prevHeading + turn * blend;
    const vigor = Math.min(1, c.speed / 55);

    let phase = this.phases.get(c.id) ?? c.id * 1.7;
    if (this.controller.playing && !this.reducedMotion) {
      phase += (Math.min(elapsedMs, 50) / 1000) * (3 + 13 * vigor) * Math.min(2, this.controller.speed);
    }
    this.phases.set(c.id, phase);

    const wet = isWater(config, x, y);
    ctx.save();
    ctx.translate(x, y);
    if (!wet) {
      ctx.fillStyle = 'rgb(70 56 28 / 0.2)';
      ctx.beginPath();
      ctx.ellipse(1.3 * this.enlarge, 2 * this.enlarge, 6.4 * this.enlarge, 4 * this.enlarge, heading, 0, TAU);
      ctx.fill();
    }
    ctx.rotate(heading);
    ctx.scale(this.enlarge, this.enlarge);
    if (wet) {
      ctx.strokeStyle = 'rgb(240 250 246 / 0.75)';
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      for (const side of [-1, 1]) {
        ctx.moveTo(-3, side * 6.5);
        ctx.lineTo(-10 - 5 * vigor, side * 9);
      }
      ctx.stroke();
    }
    drawCreature(ctx, familyStyle(c.founderId), phase, vigor, this.view.scale > 1.5);
    ctx.restore();
  }

  private drawRings(world: World): void {
    const { ctx } = this;
    const life = RING_SECONDS * config.ticksPerSecond;
    this.rings = this.rings.filter((ring) => world.tick - ring.bornAt < life);
    for (const ring of this.rings) {
      const t = (world.tick - ring.bornAt) / life;
      ctx.strokeStyle = `rgb(34 34 34 / ${0.45 * (1 - t)})`;
      ctx.lineWidth = 1.2 * this.enlarge;
      ctx.beginPath();
      ctx.arc(ring.x, ring.y, (8 + (this.reducedMotion ? 4 : 10 * t)) * this.enlarge, 0, TAU);
      ctx.stroke();
    }
  }

  /** Living relatives of the selected creature carry a thin ring, in both valleys. */
  private drawFamily(world: World, blend: number): void {
    const selection = this.controller.selection;
    if (!selection) return;
    const { ctx } = this;
    ctx.strokeStyle = 'rgb(34 34 34 / 0.45)';
    ctx.lineWidth = 1 * this.enlarge;
    for (const c of world.creatures) {
      if (c.founderId !== selection.creature.founderId) continue;
      if (c === selection.creature) continue;
      const { x, y } = this.position(c, blend);
      ctx.beginPath();
      ctx.arc(x, y, 12.5 * this.enlarge, 0, TAU);
      ctx.stroke();
    }
  }

  /** The three sectors and two water probes, placed where the latest reading was taken. */
  private drawSenses(world: World): void {
    const selection = this.controller.selection;
    if (!selection || selection.world !== world || selection.diedAt !== null) return;
    if (selection.creature.age === 0) return;
    const { ctx } = this;
    const { creature: c } = selection;
    const { range, sectorHalfAngle: split, probeForward, probeSide } = config.senses;
    ctx.save();
    ctx.translate(c.prevX, c.prevY);
    ctx.rotate(c.prevHeading);
    const edges = [-Math.PI / 2, -split, split, Math.PI / 2];
    for (let i = 0; i < 3; i++) {
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, range, edges[i], edges[i + 1]);
      ctx.closePath();
      ctx.fillStyle = `rgb(255 255 255 / ${0.12 + 0.5 * c.inputs[i]})`;
      ctx.fill();
      ctx.strokeStyle = 'rgb(34 34 34 / 0.35)';
      ctx.lineWidth = 0.9;
      ctx.stroke();
    }
    for (const [side, wet] of [[-1, c.inputs[3]], [1, c.inputs[4]]]) {
      ctx.beginPath();
      ctx.rect(probeForward - 2.4, side * probeSide - 2.4, 4.8, 4.8);
      ctx.fillStyle = wet ? '#1f6c76' : '#fff';
      ctx.fill();
      ctx.strokeStyle = INK;
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawSelectionRing(world: World, blend: number): void {
    const selection = this.controller.selection;
    if (!selection || selection.world !== world) return;
    const { ctx } = this;
    const { x, y } = this.position(selection.creature, blend);
    ctx.lineWidth = 2.2 * this.enlarge;
    if (selection.diedAt !== null) {
      // Marks where it died for a few seconds, then leaves the ground clear.
      if (world.tick - selection.diedAt > 150) return;
      const r = 6 * this.enlarge;
      ctx.strokeStyle = INK;
      ctx.beginPath();
      ctx.moveTo(x - r, y - r);
      ctx.lineTo(x + r, y + r);
      ctx.moveTo(x + r, y - r);
      ctx.lineTo(x - r, y + r);
      ctx.stroke();
      return;
    }
    ctx.strokeStyle = INK;
    ctx.beginPath();
    ctx.arc(x, y, 14 * this.enlarge, 0, TAU);
    ctx.stroke();
  }

  private drawWeather(world: World, seconds: number, elapsedMs: number): void {
    const { ctx, cloud } = this;
    if (!cloud.held) {
      const home = bankMiddle(world.upcomingRain);
      const t = this.reducedMotion ? 1 : 1 - Math.exp(-Math.min(elapsedMs, 100) / 420);
      cloud.x += (home - cloud.x) * t;
      cloud.y += (CLOUD_Y - cloud.y) * t;
    }
    // A faint shadow, just enough to tell which bank is wet.
    ctx.fillStyle = 'rgb(38 58 60 / 0.045)';
    ctx.beginPath();
    ctx.ellipse(cloud.x, cloud.y + 105, 150, 88, 0, 0, TAU);
    ctx.fill();
    if (cloud.held) this.drawDestination(world);

    // Light rain, on for a few seconds and then off again.
    const shower = this.reducedMotion ? 0 : Math.max(0, Math.sin(seconds / 4.2 + 0.7));
    if (shower > 0) {
      ctx.strokeStyle = `rgb(52 96 108 / ${0.42 * shower})`;
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      for (const drop of this.droplets) {
        const fall = (seconds * 1.5 + drop.delay) % 1;
        const x = cloud.x + drop.x;
        const y = (drop.y + fall * 46) % H;
        ctx.moveTo(x, y);
        ctx.lineTo(x, y + 7);
      }
      ctx.stroke();
    }

    // Up close the cloud thins out, so it never hides the creature being followed.
    const near = Math.min(1, Math.max(0, (this.camera.pose.zoom - 1.05) / 0.5));
    ctx.save();
    ctx.globalAlpha = 1 - 0.7 * near;
    ctx.translate(cloud.x, cloud.y);
    const lively = cloud.held || cloud.hover;
    ctx.scale(Math.min(1.5, this.enlarge), Math.min(1.5, this.enlarge));
    ctx.strokeStyle = lively ? INK : '#5f7276';
    ctx.lineWidth = lively ? 2.4 : 1.6;
    // Thin enough to show who is underneath.
    ctx.fillStyle = `rgb(253 253 249 / ${cloud.held ? 0.88 : 0.62})`;
    ctx.fill(CLOUD);
    ctx.stroke(CLOUD);
    if (this.draggable) this.drawGrip(lively);
    ctx.restore();
  }

  private drawGrip(lively: boolean): void {
    const { ctx } = this;
    ctx.strokeStyle = lively ? INK : '#6d7f83';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    for (const y of [2, 7, 12]) {
      ctx.moveTo(-9, y);
      ctx.lineTo(9, y);
    }
    ctx.stroke();
  }

  /** While the cloud is held, outlines the bank where it would land. */
  private drawDestination(world: World): void {
    const { ctx, cloud } = this;
    const east = cloud.x >= riverCenter(config, cloud.y);
    const half = config.river.halfWidth + 6;
    const side = east ? 1 : -1;
    const far = east ? W - 5 : 5;
    ctx.beginPath();
    ctx.moveTo(far, 5);
    for (let y = 5; y <= H - 5; y += 10) ctx.lineTo(riverCenter(config, y) + side * half, y);
    ctx.lineTo(far, H - 5);
    ctx.closePath();
    const moves = (east ? 'east' : 'west') !== world.upcomingRain;
    ctx.fillStyle = moves ? 'rgb(255 255 255 / 0.28)' : 'rgb(255 255 255 / 0.08)';
    ctx.fill();
    ctx.strokeStyle = INK;
    ctx.lineWidth = moves ? 2 : 1;
    ctx.setLineDash([9, 7]);
    ctx.stroke();
    ctx.setLineDash([]);
  }
}
