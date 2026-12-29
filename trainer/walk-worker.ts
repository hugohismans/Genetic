import { parentPort } from 'node:worker_threads';
import { runTrial, type LessonId, type TrialResult } from '../evolution/lessons.ts';
import { initPhysics } from '../sim/rapier.ts';

export interface Job {
  id: number;
  genomes: Float32Array[];
  lesson: LessonId;
  seconds: number;
  seeds: number[];
  help?: number;
}
export interface JobResult {
  id: number;
  /** Par génome, puis par graine. */
  results: TrialResult[][];
}

await initPhysics();
parentPort!.on('message', ({ id, genomes, lesson, seconds, seeds, help }: Job) => {
  const results = genomes.map((g) => seeds.map((s) => runTrial(g, lesson, s, seconds, help)));
  parentPort!.postMessage({ id, results } satisfies JobResult);
});
