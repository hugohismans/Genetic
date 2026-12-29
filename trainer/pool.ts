import { Worker } from 'node:worker_threads';
import type { TrialResult } from '../evolution/walk-trial.ts';
import type { Job, JobResult } from './walk-worker.ts';

type Task = Omit<Job, 'id'>;
type Trials = Omit<Task, 'genomes'>;

const CHUNK = 4;

/** Répartit les essais sur plusieurs fils. Les résultats ne dépendent pas de la répartition. */
export class Pool {
  private readonly workers: Worker[];

  constructor(threads: number) {
    this.workers = Array.from({ length: threads }, () => new Worker(new URL('./walk-worker.ts', import.meta.url)));
  }

  /** Tous les génomes sur les mêmes graines. */
  async evaluate(genomes: Float32Array[], trials: Trials): Promise<TrialResult[][]> {
    const tasks: Task[] = [];
    for (let i = 0; i < genomes.length; i += CHUNK) {
      tasks.push({ ...trials, genomes: genomes.slice(i, i + CHUNK) });
    }
    return (await this.run(tasks)).flat();
  }

  /** Un seul génome sur beaucoup de graines. */
  async examine(genome: Float32Array, trials: Trials): Promise<TrialResult[]> {
    const tasks: Task[] = [];
    for (let i = 0; i < trials.seeds.length; i += CHUNK) {
      tasks.push({ ...trials, genomes: [genome], seeds: trials.seeds.slice(i, i + CHUNK) });
    }
    return (await this.run(tasks)).flat(2);
  }

  async close(): Promise<void> {
    await Promise.all(this.workers.map((w) => w.terminate()));
  }

  private run(tasks: Task[]): Promise<TrialResult[][][]> {
    const results: TrialResult[][][] = new Array(tasks.length);
    let next = 0;
    let pending = tasks.length;
    return new Promise((resolve, reject) => {
      const feed = (worker: Worker) => {
        if (next < tasks.length) worker.postMessage({ ...tasks[next]!, id: next++ } satisfies Job);
      };
      const onMessage = this.workers.map((worker) => (reply: JobResult) => {
        results[reply.id] = reply.results;
        if (--pending > 0) return feed(worker);
        stop();
        resolve(results);
      });
      const onError = (error: unknown) => {
        stop();
        reject(error);
      };
      const stop = () =>
        this.workers.forEach((worker, i) => {
          worker.off('message', onMessage[i]!);
          worker.off('error', onError);
        });
      this.workers.forEach((worker, i) => {
        worker.on('message', onMessage[i]!);
        worker.on('error', onError);
        feed(worker);
      });
    });
  }
}
