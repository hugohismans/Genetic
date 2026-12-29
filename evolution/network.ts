import type { Rng } from '../sim/rng.ts';

/** Réseau dense à topologie fixe, activations tanh. Les poids sont un simple tableau : le génome. */
export class Network {
  readonly sizes: readonly number[];
  readonly weights: Float32Array;
  /** Activations de chaque couche après l'entrée, telles que laissées par le dernier `forward`. */
  readonly layers: readonly Float32Array[];

  constructor(sizes: readonly number[], weights: Float32Array) {
    if (weights.length !== Network.parameterCount(sizes)) {
      throw new Error(`Génome de ${weights.length} poids, ${Network.parameterCount(sizes)} attendus`);
    }
    this.sizes = sizes;
    this.weights = weights;
    this.layers = sizes.slice(1).map((n) => new Float32Array(n));
  }

  static parameterCount(sizes: readonly number[]): number {
    let count = 0;
    for (let l = 1; l < sizes.length; l++) count += (sizes[l - 1]! + 1) * sizes[l]!;
    return count;
  }

  static randomWeights(sizes: readonly number[], rng: Rng, gain = 1): Float32Array {
    const weights = new Float32Array(Network.parameterCount(sizes));
    let w = 0;
    for (let l = 1; l < sizes.length; l++) {
      const spread = gain / Math.sqrt(sizes[l - 1]!);
      for (let o = 0; o < sizes[l]!; o++) {
        for (let i = 0; i < sizes[l - 1]!; i++) weights[w++] = rng.gaussian() * spread;
        weights[w++] = 0;
      }
    }
    return weights;
  }

  /** Le tableau rendu est réutilisé à l'appel suivant. */
  forward(input: Float32Array): Float32Array {
    const weights = this.weights;
    let from = input;
    let w = 0;
    for (const to of this.layers) {
      for (let o = 0; o < to.length; o++) {
        let sum = 0;
        for (let i = 0; i < from.length; i++) sum += from[i]! * weights[w++]!;
        to[o] = Math.tanh(sum + weights[w++]!);
      }
      from = to;
    }
    return from;
  }
}
