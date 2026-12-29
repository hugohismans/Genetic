import type { TrialResult } from '../evolution/lessons.ts';
import { Pool } from './pool.ts';
import type { WalkTask } from './walk-worker.ts';

type Trials = Omit<WalkTask, 'genomes'>;

const CHUNK = 4;

/** Fait passer des essais de marche ou de relevé à des génomes. */
export class WalkPool {
  private readonly pool: Pool<WalkTask, TrialResult[][]>;

  constructor(threads: number) {
    this.pool = new Pool(threads, new URL('./walk-worker.ts', import.meta.url));
  }

  /** Tous les génomes sur les mêmes graines. */
  async evaluate(genomes: Float32Array[], trials: Trials): Promise<TrialResult[][]> {
    const tasks: WalkTask[] = [];
    for (let i = 0; i < genomes.length; i += CHUNK) {
      tasks.push({ ...trials, genomes: genomes.slice(i, i + CHUNK) });
    }
    return (await this.pool.run(tasks)).flat();
  }

  /** Un seul génome sur beaucoup de graines. */
  async examine(genome: Float32Array, trials: Trials): Promise<TrialResult[]> {
    const tasks: WalkTask[] = [];
    for (let i = 0; i < trials.seeds.length; i += CHUNK) {
      tasks.push({ ...trials, genomes: [genome], seeds: trials.seeds.slice(i, i + CHUNK) });
    }
    return (await this.pool.run(tasks)).flat(2);
  }

  close(): Promise<void> {
    return this.pool.close();
  }
}
