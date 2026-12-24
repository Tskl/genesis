import { describe, expect, it } from 'vitest';
import { clientToWorld, fitWorld, matrix, nearestWithin } from '../src/render/viewport';

describe('viewport', () => {
  it('fits the whole world and centers the letterbox', () => {
    expect(fitWorld(960, 640, false)).toEqual({ scale: 1, left: 0, top: 50, turned: false });
    expect(fitWorld(270, 600, true)).toEqual({ scale: 0.5, left: 0, top: 60, turned: true });
  });

  it.each([false, true])('maps a drawn point back to itself, turned = %s', (turned) => {
    const view = fitWorld(390, 700, turned);
    const [a, b, c, d, e, f] = matrix(view, 1);
    const point = { x: 123, y: 456 };
    const bounds = { left: 17, top: 31 };
    const world = clientToWorld(
      bounds.left + a * point.x + c * point.y + e,
      bounds.top + b * point.x + d * point.y + f,
      bounds,
      view,
    );
    expect(world.x).toBeCloseTo(point.x, 8);
    expect(world.y).toBeCloseTo(point.y, 8);
  });

  it('picks the nearest item and nothing outside the radius', () => {
    const items = [{ x: 0, y: 0 }, { x: 10, y: 0 }];
    expect(nearestWithin(items, { x: 7, y: 0 }, 20)).toBe(items[1]);
    expect(nearestWithin(items, { x: 100, y: 0 }, 20)).toBeNull();
  });
});
