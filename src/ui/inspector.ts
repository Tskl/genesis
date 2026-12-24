import type { Controller } from '../controller';
import { DEFAULT_CONFIG as config } from '../sim/config';
import { placeOf } from '../sim/river';
import { throttleOf } from '../sim/world';
import { creatureName, familyName } from '../names';
import { drawCreature } from '../render/creature';
import { INK, familyStyle } from '../render/palette';
import { byId, fitCanvas, setText } from './dom';

const MAX_CHILD_BUTTONS = 5;

/** Shows the selected creature, or its final reading once it has died. */
export class Inspector {
  private childKey = '';

  constructor(private readonly controller: Controller, private readonly choose: (id: number) => void) {
    byId('parent-link').addEventListener('click', () => {
      const parentId = this.controller.selection?.creature.parentId;
      if (parentId) this.choose(parentId);
    });
    byId('descendant').addEventListener('click', () => {
      const descendant = this.controller.livingDescendant();
      if (descendant) this.choose(descendant.id);
    });
  }

  update(): void {
    const { selection } = this.controller;
    byId('nobody').hidden = selection !== null;
    for (const id of ['somebody', 'portrait', 'clear', 'deeper']) byId(id).hidden = selection === null;
    if (!selection) {
      setText('selected-title', 'No creature selected');
      return;
    }

    const { creature: c, diedAt, world } = selection;
    const inReference = world === this.controller.twin;
    setText('selected-title', `${creatureName(c)}${inReference ? ' (reference valley)' : ''}`);
    byId('died').hidden = diedAt === null;
    if (diedAt !== null) {
      setText('died', `Died at ${(diedAt / config.ticksPerSecond).toFixed(1)} s. These are its last values.`);
    }
    const place = placeOf(config, c.x, c.y);
    setText('vitals', [
      `${(c.age / config.ticksPerSecond).toFixed(0)} s old`,
      `${c.foodEaten} ${c.foodEaten === 1 ? 'fruit' : 'fruits'} eaten`,
      place === 'river' ? 'in the river' : `${place} bank`,
    ].join(', '));
    setText('energy', `${Math.max(0, c.energy).toFixed(0)} of ${config.energy.max}`);
    meter('energy-bar', 0, Math.max(0, c.energy) / config.energy.max);
    byId('energy-bar').classList.toggle('low', c.energy < 20);
    this.updateChildren();
    this.drawPortrait();

    setText('id', String(c.id));
    setText('founder', c.parentId === null ? `${c.id} (itself)` : `${c.founderId}, ${familyName(c.founderId)}`);
    const parentAlive = c.parentId !== null && world.find(c.parentId) !== undefined;
    byId('parent-link').hidden = !parentAlive;
    byId('parent-text').hidden = parentAlive;
    setText('parent-link', `Select ${c.parentId}`);
    setText('parent-text', c.parentId === null ? 'none' : `${c.parentId} (dead)`);
    setText('depth', String(c.depth));
    if (byId<HTMLDetailsElement>('brain').open) this.updateBrain();
  }

  private updateBrain(): void {
    const c = this.controller.selection!.creature;
    const acted = c.age > 0;
    const [left, forward, right, probeLeft, probeRight, under] = c.inputs;
    setText('sense-left', acted ? left.toFixed(2) : 'n/a');
    setText('sense-forward', acted ? forward.toFixed(2) : 'n/a');
    setText('sense-right', acted ? right.toFixed(2) : 'n/a');
    const wet = (value: number): string => (value ? 'water' : 'dry');
    setText('sense-water', acted ? `${wet(probeLeft)} left, ${wet(probeRight)} right, ${wet(under)} below` : 'Acts from the next tick');

    const steer = c.outputs[0];
    const throttle = throttleOf(c.outputs);
    const side = Math.abs(steer) < 0.005 ? 'straight' : steer < 0 ? 'left' : 'right';
    setText('steering', acted ? `${steer.toFixed(2)} (${side}, ${Math.abs(steer * config.motion.turnRate).toFixed(2)} rad/s)` : 'n/a');
    setText('throttle', acted ? `${throttle.toFixed(2)} (${c.speed.toFixed(0)} units/s)` : 'n/a');
    meter('steering-bar', steer < 0 ? 0.5 + steer / 2 : 0.5, acted ? Math.abs(steer) / 2 : 0);
    meter('throttle-bar', 0, acted ? throttle : 0);
    this.drawPlate();
  }

  private updateChildren(): void {
    const { creature: c, world, diedAt } = this.controller.selection!;
    const living = world.creatures.filter((o) => o.parentId === c.id).map((o) => o.id);
    setText('offspring', `${c.childIds.length} (${living.length} alive)`);
    byId('children-row').hidden = living.length === 0;
    // After a death, offer the family line even when no direct child is left.
    const heir = diedAt !== null && living.length === 0 ? this.controller.livingDescendant() : null;
    byId('descendant').hidden = heir === null;
    if (heir) setText('descendant', `Select living descendant ${heir.id}`);

    const key = `${c.id}:${living.join()}`;
    if (key === this.childKey) return;
    this.childKey = key;
    const holder = byId('children');
    const focused = document.activeElement?.getAttribute('data-child');
    holder.replaceChildren(...living.slice(0, MAX_CHILD_BUTTONS).map((id) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = String(id);
      button.setAttribute('aria-label', `Select child ${id}`);
      button.dataset.child = String(id);
      button.addEventListener('click', () => this.choose(id));
      return button;
    }));
    if (living.length > MAX_CHILD_BUTTONS) holder.append(` and ${living.length - MAX_CHILD_BUTTONS} more`);
    if (focused) holder.querySelector<HTMLElement>(`[data-child="${focused}"]`)?.focus();
  }

  private drawPortrait(): void {
    const fitted = fitCanvas(byId<HTMLCanvasElement>('portrait'));
    if (!fitted) return;
    const { ctx, width, height } = fitted;
    const { creature: c, diedAt } = this.controller.selection!;
    ctx.translate(width / 2 + 5, height / 2);
    ctx.scale(2, 2);
    ctx.globalAlpha = diedAt === null ? 1 : 0.45;
    drawCreature(ctx, familyStyle(c.founderId), 0.6, 0.5, true);
  }

  /** The specimen plate: the creature facing up inside its own field of view. */
  private drawPlate(): void {
    const fitted = fitCanvas(byId<HTMLCanvasElement>('plate'));
    if (!fitted) return;
    const { ctx, width, height } = fitted;
    const { creature: c, diedAt } = this.controller.selection!;
    const reach = Math.min(height - 32, width / 2 - 8);
    const unit = reach / config.senses.range;
    ctx.translate(width / 2, height - 26);
    ctx.rotate(-Math.PI / 2);

    const split = config.senses.sectorHalfAngle;
    const edges = [-Math.PI / 2, -split, split, Math.PI / 2];
    for (let i = 0; i < 3; i++) {
      const wedge = (r: number): void => {
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.arc(0, 0, r, edges[i], edges[i + 1]);
        ctx.closePath();
      };
      wedge(reach);
      ctx.fillStyle = '#f3efdf';
      ctx.fill();
      // A stronger signal fills the sector further out.
      wedge(reach * c.inputs[i]);
      ctx.fillStyle = '#f0c27e';
      ctx.fill();
      wedge(reach);
      ctx.strokeStyle = '#999';
      ctx.lineWidth = 1;
      ctx.stroke();
    }
    const { probeForward, probeSide } = config.senses;
    for (const [side, wet] of [[-1, c.inputs[3]], [1, c.inputs[4]]]) {
      ctx.fillStyle = wet ? '#1f6c76' : '#fff';
      ctx.strokeStyle = INK;
      ctx.beginPath();
      ctx.rect(probeForward * unit * 1.5 - 4, side * probeSide * unit * 1.5 - 4, 8, 8);
      ctx.fill();
      ctx.stroke();
    }
    ctx.scale(1.7, 1.7);
    ctx.globalAlpha = diedAt === null ? 1 : 0.45;
    drawCreature(ctx, familyStyle(c.founderId), 0.6, 0.4);
  }
}

function meter(id: string, start: number, length: number): void {
  const bar = byId(id).firstElementChild as HTMLElement;
  bar.style.left = `${start * 100}%`;
  bar.style.width = `${Math.min(1, length) * 100}%`;
}
