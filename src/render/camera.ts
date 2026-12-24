import { OVERVIEW, type CameraPose } from './viewport';

/** Glides toward a target pose. Both valleys share one camera, so they always match. */
export class Camera {
  readonly pose: CameraPose = { ...OVERVIEW };
  private target: CameraPose = { ...OVERVIEW };
  private paceMs = 450;

  aim(target: CameraPose, paceMs = 450): void {
    this.target = target;
    this.paceMs = paceMs;
  }

  jump(): void {
    Object.assign(this.pose, this.target);
  }

  update(elapsedMs: number): void {
    const t = 1 - Math.exp(-Math.min(elapsedMs, 100) / this.paceMs);
    this.pose.x += (this.target.x - this.pose.x) * t;
    this.pose.y += (this.target.y - this.pose.y) * t;
    // Zoom is a ratio, so it eases on a logarithmic scale.
    this.pose.zoom *= (this.target.zoom / this.pose.zoom) ** t;
  }
}
