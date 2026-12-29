import { Rng, type RngState } from '../sim/rng.ts';

export interface OptimizerState {
  kind: string;
  rng: RngState;
  numbers: Record<string, number>;
  arrays: Record<string, Float32Array>;
}

/** Un optimiseur propose des génomes, puis apprend de leurs notes. Tous s'échangent librement. */
export interface Optimizer {
  readonly kind: string;
  ask(): Float32Array[];
  /** Notes dans l'ordre de `ask()`, plus haut = mieux. */
  tell(scores: ArrayLike<number>): void;
  /** Le meilleur génome connu à cet instant. */
  champion(): Float32Array;
  state(): OptimizerState;
}

export interface OptimizerOptions {
  population: number;
  seed: number;
}

/** Élitisme, tournoi, croisement uniforme, mutation gaussienne dont l'amplitude évolue aussi. */
export class GeneticAlgorithm implements Optimizer {
  readonly kind = 'ga';
  private readonly rng: Rng;
  private readonly size: number;
  private genomes: Float32Array[];
  private sigmas: Float32Array;

  constructor(from: OptimizerState) {
    this.rng = new Rng(from.rng);
    this.size = from.numbers.population!;
    this.sigmas = from.arrays.sigmas!.slice();
    const all = from.arrays.genomes!;
    const length = all.length / this.size;
    this.genomes = Array.from({ length: this.size }, (_, i) => all.slice(i * length, (i + 1) * length));
  }

  static create(initial: (rng: Rng) => Float32Array, { population, seed }: OptimizerOptions): GeneticAlgorithm {
    const rng = new Rng(seed);
    const genomes = Array.from({ length: population }, () => initial(rng));
    return new GeneticAlgorithm({
      kind: 'ga',
      rng: rng.state,
      numbers: { population },
      arrays: { genomes: concat(genomes), sigmas: new Float32Array(population).fill(0.05) },
    });
  }

  ask(): Float32Array[] {
    return this.genomes;
  }

  tell(scores: ArrayLike<number>): void {
    const { rng, size } = this;
    const order = [...this.genomes.keys()].sort((a, b) => scores[b]! - scores[a]! || a - b);
    const elite = Math.max(1, Math.round(size * 0.04));
    const tournament = () => {
      let best = Math.floor(rng.next() * size);
      for (let i = 0; i < 4; i++) best = Math.min(best, Math.floor(rng.next() * size));
      return order[best]!;
    };
    const genomes: Float32Array[] = order.slice(0, elite).map((i) => this.genomes[i]!);
    const sigmas = new Float32Array(size);
    for (let i = 0; i < elite; i++) sigmas[i] = this.sigmas[order[i]!]!;
    while (genomes.length < size) {
      const a = tournament();
      const mother = this.genomes[a]!;
      const father = rng.next() < 0.3 ? this.genomes[tournament()]! : mother;
      const sigma = Math.min(0.3, Math.max(0.002, this.sigmas[a]! * Math.exp(0.25 * rng.gaussian())));
      const child = new Float32Array(mother.length);
      for (let k = 0; k < child.length; k++) {
        child[k] = (rng.next() < 0.5 ? mother[k]! : father[k]!) + sigma * rng.gaussian();
      }
      sigmas[genomes.length] = sigma;
      genomes.push(child);
    }
    this.genomes = genomes;
    this.sigmas = sigmas;
  }

  champion(): Float32Array {
    return this.genomes[0]!;
  }

  state(): OptimizerState {
    return {
      kind: this.kind,
      rng: this.rng.state,
      numbers: { population: this.size },
      arrays: { genomes: concat(this.genomes), sigmas: this.sigmas },
    };
  }
}

/**
 * Stratégie d'évolution (style OpenAI-ES) : une population de variantes par paires opposées
 * autour d'un même individu, qui se déplace vers ce qui a le mieux marché.
 */
export class EvolutionStrategy implements Optimizer {
  readonly kind = 'es';
  private readonly rng: Rng;
  private readonly size: number;
  private readonly sigma: number;
  private readonly rate: number;
  private step: number;
  private readonly center: Float32Array;
  private readonly m: Float32Array;
  private readonly v: Float32Array;
  private noise: Float32Array[] = [];

  constructor(from: OptimizerState) {
    this.rng = new Rng(from.rng);
    this.size = from.numbers.population!;
    this.sigma = from.numbers.sigma!;
    this.rate = from.numbers.rate!;
    this.step = from.numbers.step!;
    this.center = from.arrays.center!.slice();
    this.m = from.arrays.m!.slice();
    this.v = from.arrays.v!.slice();
  }

  static create(
    initial: (rng: Rng) => Float32Array,
    { population, seed, sigma = 0.05, rate = 0.02 }: OptimizerOptions & { sigma?: number; rate?: number },
  ): EvolutionStrategy {
    if (population % 2) throw new Error('La population doit être paire');
    const rng = new Rng(seed);
    const center = initial(rng);
    return new EvolutionStrategy({
      kind: 'es',
      rng: rng.state,
      numbers: { population, sigma, rate, step: 0 },
      arrays: { center, m: new Float32Array(center.length), v: new Float32Array(center.length) },
    });
  }

  ask(): Float32Array[] {
    this.noise = Array.from({ length: this.size / 2 }, () =>
      Float32Array.from(this.center, () => this.rng.gaussian()),
    );
    return this.noise.flatMap((n) => [
      this.center.map((c, i) => c + this.sigma * n[i]!),
      this.center.map((c, i) => c - this.sigma * n[i]!),
    ]);
  }

  tell(scores: ArrayLike<number>): void {
    // Rangs plutôt que notes brutes : un coup de chance isolé ne domine pas.
    const order = Array.from({ length: this.size }, (_, i) => i).sort((a, b) => scores[a]! - scores[b]! || a - b);
    const rank = new Float32Array(this.size);
    order.forEach((who, r) => (rank[who] = r / (this.size - 1) - 0.5));
    const gradient = new Float32Array(this.center.length);
    this.noise.forEach((n, k) => {
      const weight = (rank[2 * k]! - rank[2 * k + 1]!) / (this.size * this.sigma);
      for (let i = 0; i < gradient.length; i++) gradient[i]! += weight * n[i]!;
    });
    this.step++;
    const fixM = 1 - 0.9 ** this.step;
    const fixV = 1 - 0.999 ** this.step;
    for (let i = 0; i < gradient.length; i++) {
      const g = gradient[i]! - 0.005 * this.center[i]!;
      this.m[i] = 0.9 * this.m[i]! + 0.1 * g;
      this.v[i] = 0.999 * this.v[i]! + 0.001 * g * g;
      this.center[i]! += (this.rate * (this.m[i]! / fixM)) / (Math.sqrt(this.v[i]! / fixV) + 1e-8);
    }
  }

  champion(): Float32Array {
    return this.center;
  }

  state(): OptimizerState {
    const { size: population, sigma, rate, step } = this;
    return {
      kind: this.kind,
      rng: this.rng.state,
      numbers: { population, sigma, rate, step },
      arrays: { center: this.center.slice(), m: this.m.slice(), v: this.v.slice() },
    };
  }
}

export function restoreOptimizer(state: OptimizerState): Optimizer {
  if (state.kind === 'ga') return new GeneticAlgorithm(state);
  if (state.kind === 'es') return new EvolutionStrategy(state);
  throw new Error(`Optimiseur inconnu : ${state.kind}`);
}

function concat(parts: Float32Array[]): Float32Array {
  const out = new Float32Array(parts.length * parts[0]!.length);
  parts.forEach((p, i) => out.set(p, i * p.length));
  return out;
}
