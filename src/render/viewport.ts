import { DEFAULT_CONFIG } from '../sim/config';

const { width: W, height: H } = DEFAULT_CONFIG.world;

/** Where the whole valley sits inside the canvas, in CSS pixels. */
export interface Viewport {
  scale: number;
  left: number;
  top: number;
  /** True when the valley is turned a quarter clockwise to fill a portrait screen. */
  turned: boolean;
}

/** Fits the whole world inside the box and centers it, leaving letterbox space where needed. */
export function fitWorld(boxWidth: number, boxHeight: number, turned: boolean): Viewport {
  const [w, h] = turned ? [H, W] : [W, H];
  const scale = Math.min(boxWidth / w, boxHeight / h);
  return { scale, left: (boxWidth - w * scale) / 2, top: (boxHeight - h * scale) / 2, turned };
}

export interface CameraPose {
  x: number;
  y: number;
  /** 1 shows the whole valley. */
  zoom: number;
}

export const OVERVIEW: CameraPose = { x: W / 2, y: H / 2, zoom: 1 };

/** Looks at one point of the world, without ever showing space beyond an edge it can avoid. */
export function lookAt(boxWidth: number, boxHeight: number, turned: boolean, pose: CameraPose): Viewport {
  const scale = fitWorld(boxWidth, boxHeight, turned).scale * pose.zoom;
  const place = (box: number, content: number, focus: number): number =>
    content <= box ? (box - content) / 2 : Math.min(0, Math.max(box - content, box / 2 - focus));
  return turned
    ? {
        scale,
        left: place(boxWidth, H * scale, (H - pose.y) * scale),
        top: place(boxHeight, W * scale, pose.x * scale),
        turned,
      }
    : {
        scale,
        left: place(boxWidth, W * scale, pose.x * scale),
        top: place(boxHeight, H * scale, pose.y * scale),
        turned,
      };
}

/** World to canvas transform in the order canvas setTransform expects. */
export function matrix(v: Viewport, pixelRatio: number): [number, number, number, number, number, number] {
  const s = v.scale * pixelRatio;
  const left = v.left * pixelRatio;
  const top = v.top * pixelRatio;
  return v.turned ? [0, s, -s, 0, left + H * s, top] : [s, 0, 0, s, left, top];
}

/** World to CSS pixels inside the canvas box, through the same transform the drawing uses. */
export function worldToBox(point: { x: number; y: number }, v: Viewport): { x: number; y: number } {
  const [a, b, c, d, e, f] = matrix(v, 1);
  return { x: a * point.x + c * point.y + e, y: b * point.x + d * point.y + f };
}

/** The inverse of the drawing transform: maps a client position
 * units through the real canvas bounds. */
export function clientToWorld(
  clientX: number,
  clientY: number,
  bounds: { left: number; top: number },
  v: Viewport,
): { x: number; y: number } {
  const px = (clientX - bounds.left - v.left) / v.scale;
  const py = (clientY - bounds.top - v.top) / v.scale;
  return v.turned ? { x: py, y: H - px } : { x: px, y: py };
}

export function nearestWithin<T extends { x: number; y: number }>(
  items: readonly T[],
  point: { x: number; y: number },
  radius: number,
): T | null {
  let best = radius;
  let nearest: T | null = null;
  for (const item of items) {
    const distance = Math.hypot(item.x - point.x, item.y - point.y);
    if (distance <= best) {
      best = distance;
      nearest = item;
    }
  }
  return nearest;
}
