import { parentPort } from 'node:worker_threads';
import { runWalkTrial, type LessonId, type TrialResult } from '../evolution/walk-trial.ts';
import { initPhysics } from '../sim/rapier.ts';

export interface Job {
  id: number;
  genomes: Float32Array[];
  lesson: LessonId;
  seconds: number;
  seeds: number[];
}
export interface JobResult {
  id: number;
  /** Par génome, puis par graine. */
  results: TrialResult[][];
}

await initPhysics();
parentPort!.on('message', ({ id, genomes, lesson, seconds, seeds }: Job) => {
  const results = genomes.map((g) => seeds.map((s) => runWalkTrial(g, lesson, s, seconds)));
  parentPort!.postMessage({ id, results } satisfies JobResult);
});
