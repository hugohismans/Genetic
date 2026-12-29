import { Network } from '../evolution/network.ts';
import { EvolutionStrategy, GeneticAlgorithm, restoreOptimizer, type Optimizer } from '../evolution/optimizer.ts';
import { LESSONS, type LessonId, type TrialResult } from '../evolution/walk-trial.ts';
import type { Rng } from '../sim/rng.ts';
import type { Pool } from './pool.ts';
import type { JournalLine, RunStore } from './run-store.ts';

const CHECK_EVERY = 10;
const CHECK_TRIALS = 32;
/** Graines réservées au contrôle, jamais vues à l'entraînement. */
const CHECK_SEED = 1_000_000_000;

/** Le même examen à toutes les générations, quelle que soit la leçon : la courbe reste comparable. */
const EXAM = { lesson: 'steer', seconds: 12 } as const;

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;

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
  private readonly optimizer: Optimizer;
  private readonly store: RunStore;
  private readonly pool: Pool;

  /** Reprend au dernier point de sauvegarde, ou part de zéro. */
  constructor(store: RunStore, pool: Pool) {
    this.store = store;
    this.pool = pool;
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
    const { generation, optimizer, store } = this;
    const lesson = LESSONS[this.lesson]!;
    const task = { lesson: lesson.id, seconds: lesson.seconds };
    const { trials, seed } = store.config;

    const line: JournalLine = { generation, lesson: lesson.id, mean: 0, best: 0 };
    let passed = false;
    if (isArchived(generation) || generation % CHECK_EVERY === 0) {
      const champion = optimizer.champion();
      line.champion = await this.check(champion, EXAM);
      const lessonSuccess =
        lesson.id === EXAM.lesson ? line.champion.success : (await this.check(champion, task)).success;
      passed = lessonSuccess >= lesson.passAt;
      if (isArchived(generation) || passed) store.saveChampion(generation, champion);
    }

    // Mêmes essais pour toute la génération, renouvelés à la suivante : ni chance, ni par-cœur.
    const seeds = Array.from({ length: trials }, (_, i) => (seed * 7919 + generation * trials + i) % CHECK_SEED);
    const results = await this.pool.evaluate(optimizer.ask(), { ...task, seeds });
    const scores = results.map((r) => mean(r.map((t) => t.score)));
    optimizer.tell(scores);
    line.mean = mean(scores);
    line.best = Math.max(...scores);
    store.log(line);

    this.generation++;
    if (passed && this.lesson < LESSONS.length - 1) this.lesson++;
    return line;
  }

  save(): void {
    this.store.saveCheckpoint({
      generation: this.generation,
      lesson: this.lesson,
      optimizer: this.optimizer.state(),
    });
  }

  private async check(weights: Float32Array, task: { lesson: LessonId; seconds: number }) {
    const seeds = Array.from({ length: CHECK_TRIALS }, (_, i) => CHECK_SEED + i);
    const results: TrialResult[] = await this.pool.examine(weights, { ...task, seeds });
    return {
      score: mean(results.map((r) => r.score)),
      success: mean(results.map((r) => Number(r.success))),
      fell: mean(results.map((r) => Number(r.fell))),
      tracking: mean(results.map((r) => r.tracking)),
    };
  }
}
