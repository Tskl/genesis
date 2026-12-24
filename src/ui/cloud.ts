import type { Controller } from '../controller';
import { DEFAULT_CONFIG as config, type Bank } from '../sim/config';
import { riverCenter } from '../sim/river';
import type { Scene } from '../render/scene';
import { clientToWorld } from '../render/viewport';
import { byId } from './dom';

const MIN_TARGET = 44;
/** Movement below this many pixels is a tap, not a drag. */
const TAP_PIXELS = 5;

/**
 * A real button laid over the drawn cloud. It carries focus, the accessible name and the drag,
 * so the canvas underneath only ever receives taps on creatures.
 */
export class CloudHandle {
  private readonly button = byId<HTMLButtonElement>('cloud');
  private grab: { pointer: number; dx: number; dy: number; fromX: number; fromY: number; moved: boolean } | null = null;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly scene: Scene,
    private readonly controller: Controller,
    private readonly moveRain: (destination: Bank) => void,
    private readonly tapThrough: (event: PointerEvent) => void,
  ) {
    const { button } = this;
    button.addEventListener('pointerdown', (event) => this.start(event));
    button.addEventListener('pointermove', (event) => this.drag(event));
    button.addEventListener('pointerup', (event) => this.drop(event));
    button.addEventListener('pointercancel', () => this.cancel());
    button.addEventListener('lostpointercapture', () => this.cancel());
    button.addEventListener('pointerenter', () => { scene.cloud.hover = true; });
    button.addEventListener('pointerleave', () => { scene.cloud.hover = false; });
    button.addEventListener('click', (event) => {
      // A mouse or finger press ends in `drop`. Only keyboards and assistive tools click here.
      if (event.detail === 0) this.moveRain(this.opposite);
    });
    button.addEventListener('keydown', (event) => {
      const bank = ({ ArrowLeft: 'west', ArrowRight: 'east' } as const)[event.key];
      if (!bank) return;
      event.preventDefault();
      if (bank !== this.controller.world.upcomingRain) this.moveRain(bank);
    });
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') this.cancel();
    });
  }

  get held(): boolean {
    return this.grab?.moved ?? false;
  }

  /** The bank under the cloud right now. */
  get over(): Bank {
    const { x, y } = this.scene.cloud;
    return x < riverCenter(config, y) ? 'west' : 'east';
  }

  /** Keeps the button on top of the drawing. */
  update(): void {
    const box = this.scene.cloudBox();
    const { world } = this.controller;
    this.button.hidden = box === null || world.extinctAt !== null;
    if (!box) return;
    const width = Math.max(MIN_TARGET, box.width);
    const height = Math.max(MIN_TARGET, box.height);
    this.button.style.width = `${width}px`;
    this.button.style.height = `${height}px`;
    this.button.style.transform = `translate(${box.x - width / 2}px, ${box.y - height / 2}px)`;
    const label = `Rain cloud, ${world.upcomingRain} bank. Drag it, or press Enter to move the rain ${this.opposite}.`;
    if (this.button.getAttribute('aria-label') !== label) this.button.setAttribute('aria-label', label);
  }

  private get opposite(): Bank {
    return this.controller.world.upcomingRain === 'west' ? 'east' : 'west';
  }

  private toWorld(event: PointerEvent): { x: number; y: number } {
    return clientToWorld(event.clientX, event.clientY, this.canvas.getBoundingClientRect(), this.scene.view);
  }

  private start(event: PointerEvent): void {
    if (event.button !== 0 || this.grab) return;
    const { cloud } = this.scene;
    const point = this.toWorld(event);
    this.grab = {
      pointer: event.pointerId, dx: cloud.x - point.x, dy: cloud.y - point.y,
      fromX: event.clientX, fromY: event.clientY, moved: false,
    };
    this.button.setPointerCapture(event.pointerId);
  }

  private drag(event: PointerEvent): void {
    if (this.grab?.pointer !== event.pointerId) return;
    if (!this.grab.moved) {
      if (Math.hypot(event.clientX - this.grab.fromX, event.clientY - this.grab.fromY) < TAP_PIXELS) return;
      this.grab.moved = true;
      this.scene.cloud.held = true;
    }
    const { width, height } = config.world;
    const point = this.toWorld(event);
    this.scene.cloud.x = Math.min(width, Math.max(0, point.x + this.grab.dx));
    this.scene.cloud.y = Math.min(height, Math.max(0, point.y + this.grab.dy));
  }

  private drop(event: PointerEvent): void {
    if (this.grab?.pointer !== event.pointerId) return;
    const { moved } = this.grab;
    const bank = this.over;
    this.cancel();
    if (!moved) {
      this.tapThrough(event);
      return;
    }
    if (bank !== this.controller.world.upcomingRain) this.moveRain(bank);
  }

  /** Lets go without changing anything. The cloud drifts back by itself. */
  private cancel(): void {
    this.grab = null;
    this.scene.cloud.held = false;
  }
}
