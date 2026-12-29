import { Network } from '../evolution/network.ts';
import { EvolutionStrategy, GeneticAlgorithm, restoreOptimizer, type Optimizer } from '../evolution/optimizer.ts';
import { PROGRAMS, type Program } from '../evolution/lessons.ts';
import type { Rng } from '../sim/rng.ts';
import type { WalkPool } from './walk-pool.ts';
import type { JournalLine, RunStore } from './run-store.ts';

const CHECK_EVERY = 10;
const CHECK_TRIALS = 40;
/** Graines réservées au contrôle, jamais vues à l'entraînement. */
const CHECK_SEED = 1_000_000_000;

export const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;

/** Dense au début, quand tout change, puis de plus en plus espacé. La génération 0 en fait partie. */
export function isArchived(generation: number): boolean {
  if (generation <= 10) return true;
  if (generation <= 100) return generation % 10 === 0;
  if (generation <= 1000) return generation % 50 === 0;
  return generation % 250 === 0;
}

/** Fait avancer un entraînement, une génération à la fois. */
export class Session {
  generation: number;
  lesson: number;
  private readonly program: Program;
  private readonly optimizer: Optimizer;
  private readonly store: RunStore;
  private readonly pool: WalkPool;

  /** Reprend au dernier point de sauvegarde, ou part de zéro. */
  constructor(store: RunStore, pool: WalkPool) {
    this.store = store;
    this.pool = pool;
    this.program = PROGRAMS[store.config.program ?? 'walk'];
    if (store.checkpointGenerations().length > 0) {
      const point = store.loadCheckpoint();
      this.generation = point.generation;
      this.lesson = point.lesson;
      this.optimizer = restoreOptimizer(point.optimizer);
      store.truncateJournal(this.generation);
    } else {
      const { optimizer, population, seed, sizes } = store.config;
      const initial = (rng: Rng) => Network.randomWeights(sizes, rng);
      this.generation = 0;
      this.lesson = 0;
      this.optimizer = (optimizer === 'ga' ? GeneticAlgorithm : EvolutionStrategy).create(initial, {
        population,
        seed,
      });
    }
  }

  async advance(): Promise<JournalLine> {
    const { generation, optimizer, store, pool } = this;
    const { lessons, exam } = this.program;
    const lesson = lessons[this.lesson]!;
    const task = { lesson: lesson.id, seconds: lesson.seconds, help: lesson.help ?? 0 };
    const { trials, seed } = store.config;

    const line: JournalLine = { generation, lesson: lesson.id, label: lesson.label, mean: 0, best: 0 };
    let passed = false;
    if (isArchived(generation) || generation % CHECK_EVERY === 0) {
      const champion = optimizer.champion();
      line.champion = await examine(pool, champion, exam);
      const lessonSuccess =
        lesson.id === exam.lesson && !task.help ? line.champion.success : (await examine(pool, champion, task)).success;
      passed = lessonSuccess >= lesson.passAt;
      if (isArchived(generation) || passed) store.saveChampion(generation, champion);
    }

    // Mêmes essais pour toute la génération, renouvelés à la suivante : ni chance, ni par-cœur.
    const seeds = Array.from({ length: trials }, (_, i) => (seed * 7919 + generation * trials + i) % CHECK_SEED);
    const results = await pool.evaluate(optimizer.ask(), { ...task, seeds });
    const scores = results.map((r) => mean(r.map((t) => t.score)));
    optimizer.tell(scores);
    line.mean = mean(scores);
    line.best = Math.max(...scores);
    store.log(line);

    this.generation++;
    if (passed && this.lesson < lessons.length - 1) this.lesson++;
    return line;
  }

  /** Sauvegarde complète, et archive du champion du moment : le site montre toujours le dernier. */
  save(final = false): void {
    if (final) this.store.saveChampion(this.generation, this.optimizer.champion());
    this.store.saveCheckpoint({
      generation: this.generation,
      lesson: this.lesson,
      optimizer: this.optimizer.state(),
    });
  }
}

/** Note un génome sur des graines réservées au contrôle. */
export async function examine(pool: WalkPool, weights: Float32Array, exam: Program['exam'] & { help?: number }) {
  const seeds = Array.from({ length: CHECK_TRIALS }, (_, i) => CHECK_SEED + i);
  const results = await pool.examine(weights, { ...exam, seeds });
  return {
    score: mean(results.map((r) => r.score)),
    success: mean(results.map((r) => Number(r.success))),
    fell: mean(results.map((r) => Number(r.fell))),
    tracking: mean(results.map((r) => r.tracking)),
  };
}
