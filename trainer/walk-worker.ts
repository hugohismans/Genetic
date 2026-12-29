import { parentPort } from 'node:worker_threads';
import { runTrial, type LessonId, type TrialResult } from '../evolution/lessons.ts';
import { initPhysics } from '../sim/rapier.ts';
import type { Reply } from './pool.ts';

export interface WalkTask {
  genomes: Float32Array[];
  lesson: LessonId;
  seconds: number;
  seeds: number[];
  help?: number;
}

await initPhysics();
parentPort!.on('message', ({ id, task }: { id: number; task: WalkTask }) => {
  const { genomes, lesson, seconds, seeds, help } = task;
  const result = genomes.map((g) => seeds.map((s) => runTrial(g, lesson, s, seconds, help)));
  parentPort!.postMessage({ id, result } satisfies Reply<TrialResult[][]>);
});
