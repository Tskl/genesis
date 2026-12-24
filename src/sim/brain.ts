import type { SimConfig } from './config';
import { tanh } from './math';
import type { Rng } from './rng';

export const INPUTS = 7;
export const HIDDEN = 6;
export const OUTPUTS = 2;

/**
 * Genome layout: hidden neurons first, then output neurons.
 * Each neuron stores its bias followed by its incoming weights.
 */
export const GENOME_LENGTH = HIDDEN * (INPUTS + 1) + OUTPUTS * (HIDDEN + 1);

export type Genome = Float64Array;

const hidden = new Float64Array(HIDDEN);

/** Feed-forward pass, tanh on both layers. Writes [steering, throttle signal] into `outputs`. */
export function think(genome: Genome, inputs: ArrayLike<number>, outputs: Float64Array): void {
  let gene = 0;
  for (let h = 0; h < HIDDEN; h++) {
    let sum = genome[gene++];
    for (let i = 0; i < INPUTS; i++) sum += genome[gene++] * inputs[i];
    hidden[h] = tanh(sum);
  }
  for (let o = 0; o < OUTPUTS; o++) {
    let sum = genome[gene++];
    for (let h = 0; h < HIDDEN; h++) sum += genome[gene++] * hidden[h];
    outputs[o] = tanh(sum);
  }
}

export function randomGenome(rng: Rng, config: SimConfig): Genome {
  const limit = config.brain.initialLimit;
  return Float64Array.from({ length: GENOME_LENGTH }, () => rng.range(-limit, limit));
}

/** Returns a mutated copy. The parent genome is never written to. */
export function mutatedCopy(parent: Genome, rng: Rng, config: SimConfig): Genome {
  const { probability, amount, limit } = config.mutation;
  const child = parent.slice();
  for (let i = 0; i < child.length; i++) {
    if (rng.next() < probability) {
      child[i] = Math.min(limit, Math.max(-limit, child[i] + rng.range(-amount, amount)));
    }
  }
  return child;
}
