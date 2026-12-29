import { parentPort, workerData } from 'node:worker_threads';
import type { LegWeights } from '../evolution/creature.ts';
import { hiderWins, playMatch, playSketch } from '../evolution/match.ts';
import type { Role } from '../sim/hide-and-seek.ts';
import { initPhysics } from '../sim/rapier.ts';
import type { Reply } from './pool.ts';

export interface Fixture {
  seed: number;
  /** Joueurs par équipe. */
  team: number;
  opponent: Float32Array;
}

export interface DuelTask {
  role: Role;
  genomes: Float32Array[];
  /** Chaque génome joue toutes ces parties. */
  fixtures: Fixture[];
  /** Vraie physique, ou pions. */
  real: boolean;
  seekerField: number;
}

export interface DuelResult {
  /** Part du temps gagnée, puis part des parties gagnées. */
  score: number;
  won: number;
}

const legs = workerData as LegWeights;
await initPhysics();
parentPort!.on('message', ({ id, task }: { id: number; task: DuelTask }) => {
  const { role, genomes, fixtures, real, seekerField } = task;
  const result = genomes.map((mine) => {
    let sum = 0;
    let wins = 0;
    for (const { seed, team, opponent } of fixtures) {
      const brains = role === 'hider' ? { hider: mine, seeker: opponent } : { hider: opponent, seeker: mine };
      const rules = { seed, team, seekerField };
      const hidden = real ? playMatch(rules, brains, legs) : playSketch(rules, brains);
      if (hiderWins(hidden) === (role === 'hider')) wins++;
      sum += role === 'hider' ? hidden : 1 - hidden;
    }
    return { score: sum / fixtures.length, won: wins / fixtures.length };
  });
  parentPort!.postMessage({ id, result } satisfies Reply<DuelResult[]>);
});
