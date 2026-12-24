import type { FamilyStyle } from './palette';

type Ctx = CanvasRenderingContext2D;
const TAU = Math.PI * 2;

const BODY = new Path2D('M7 0C6.6 -3.3 3.2 -4.2 0 -3.9C-3.2 -3.5 -5.4 -2 -7 0C-5.4 2 -3.2 3.5 0 3.9C3.2 4.2 6.6 3.3 7 0Z');

/** Half the side of a cached body, in creature units. Holds the body, fins and pale edge. */
const REACH = 9;
/** Pixels per creature unit in the cached body: enough for the whole valley, or for a close view. */
const DETAIL = { normal: 4, close: 9 };

const bodies = new WeakMap<FamilyStyle, { normal?: HTMLCanvasElement; close?: HTMLCanvasElement }>();

/** The still part of a creature, painted once per family and level of detail. */
function bodyOf(style: FamilyStyle, level: 'normal' | 'close'): HTMLCanvasElement {
  let cached = bodies.get(style);
  if (!cached) bodies.set(style, (cached = {}));
  if (!cached[level]) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 2 * REACH * DETAIL[level];
    const ctx = canvas.getContext('2d')!;
    ctx.scale(DETAIL[level], DETAIL[level]);
    ctx.translate(REACH, REACH);
    paintBody(ctx, style, level === 'close');
    cached[level] = canvas;
  }
  return cached[level];
}

/**
 * Draws a seed-shaped swimmer about 14 units long, centered on the origin and facing +x.
 * `close` adds fin rays and a tail vein that would only blur at normal size.
 */
export function drawCreature(
  ctx: Ctx, style: FamilyStyle, phase: number, vigor: number, close = false,
): void {
  const sway = Math.sin(phase) * (0.8 + 2.2 * vigor);
  ctx.beginPath();
  ctx.moveTo(-4.5, -1.8);
  ctx.quadraticCurveTo(-9, -0.8 - sway * 0.4, -13, sway);
  ctx.quadraticCurveTo(-9, 0.8 - sway * 0.4, -4.5, 1.8);
  edge(ctx);
  ctx.stroke();
  ctx.fillStyle = style.body;
  ctx.fill();
  if (close) {
    ctx.strokeStyle = style.mark;
    ctx.lineWidth = 0.35;
    ctx.beginPath();
    ctx.moveTo(-6, 0);
    ctx.quadraticCurveTo(-9, -sway * 0.4, -12, sway * 0.85);
    ctx.stroke();
  }
  ctx.drawImage(bodyOf(style, close ? 'close' : 'normal'), -REACH, -REACH, 2 * REACH, 2 * REACH);
}

/** A thin pale edge separates a creature from grass, water and neighbors. */
function edge(ctx: Ctx): void {
  ctx.strokeStyle = 'rgb(253 251 240 / 0.9)';
  ctx.lineWidth = 1.7;
  ctx.lineJoin = 'round';
}

function paintBody(ctx: Ctx, style: FamilyStyle, close: boolean): void {
  const fins = new Path2D();
  for (const side of [-1, 1]) {
    fins.moveTo(1.5, side * 3);
    fins.quadraticCurveTo(0, side * 7, -3.4, side * 6.2);
    fins.quadraticCurveTo(-3.6, side * 4.4, -2, side * 2.6);
  }
  edge(ctx);
  ctx.stroke(fins);
  // The rear stays open, where the tail joins.
  ctx.save();
  ctx.beginPath();
  ctx.rect(-5.2, -REACH, 2 * REACH, 2 * REACH);
  ctx.clip();
  ctx.stroke(BODY);
  ctx.restore();
  ctx.fillStyle = style.body;
  ctx.fill(fins);
  ctx.fill(BODY);
  if (close) {
    ctx.strokeStyle = style.mark;
    ctx.lineWidth = 0.35;
    ctx.beginPath();
    for (const side of [-1, 1]) {
      ctx.moveTo(-0.6, side * 4);
      ctx.lineTo(-2.6, side * 5.8);
      ctx.moveTo(-1.6, side * 3.7);
      ctx.lineTo(-3, side * 5);
    }
    ctx.stroke();
  }

  // Family marking
  ctx.save();
  ctx.clip(BODY);
  ctx.fillStyle = style.mark;
  ctx.beginPath();
  switch (style.pattern) {
    case 'stripe':
      ctx.rect(-7, -0.7, 9, 1.4);
      break;
    case 'spots':
      for (const [x, y] of [[-3.4, 0], [-0.6, -1.9], [-0.6, 1.9]]) {
        ctx.moveTo(x + 0.95, y);
        ctx.arc(x, y, 0.95, 0, TAU);
      }
      break;
    case 'band':
      ctx.rect(-3.4, -5, 1.5, 10);
      ctx.rect(-0.4, -5, 1.5, 10);
      break;
    case 'saddle':
      ctx.ellipse(-1.8, 0, 2.3, 2.1, 0, 0, TAU);
      break;
  }
  ctx.fill();
  ctx.restore();

  // Two eyes
  for (const y of [-2, 2]) {
    ctx.fillStyle = '#fff';
    ctx.beginPath();
    ctx.arc(4, y, 1.1, 0, TAU);
    ctx.fill();
    ctx.fillStyle = '#222';
    ctx.beginPath();
    ctx.arc(4.35, y, 0.6, 0, TAU);
    ctx.fill();
  }
}

/** Amber fruit. Nothing else in the valley is round and orange. */
export function drawFruit(ctx: Ctx, x: number, y: number, size: number): void {
  ctx.fillStyle = '#e08a12';
  ctx.beginPath();
  ctx.arc(x, y, 2.9 * size, 0, TAU);
  ctx.fill();
}
