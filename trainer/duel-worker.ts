import { parentPort, workerData } from 'node:worker_threads';
import type { LegWeights } from '../evolution/creature.ts';
import { hiderWins, playMatch, playSketch } from '../evolution/match.ts';
import type { Odds, Role } from '../sim/hide-and-seek.ts';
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
  /** Règles d'équilibre, par taille d'équipe. */
  odds: Odds[];
}

export interface DuelResult {
  /** Part du temps gagnée. */
  score: number;
  /** Parties gagnées et jouées, par taille d'équipe. */
  record: { won: number; played: number }[];
}

const legs = workerData as LegWeights;
await initPhysics();
parentPort!.on('message', ({ id, task }: { id: number; task: DuelTask }) => {
  const { role, genomes, fixtures, real, odds } = task;
  const result = genomes.map((mine) => {
    let sum = 0;
    const record = odds.map(() => ({ won: 0, played: 0 }));
    for (const { seed, team, opponent } of fixtures) {
      const brains = role === 'hider' ? { hider: mine, seeker: opponent } : { hider: opponent, seeker: mine };
      const rules = { seed, team, ...odds[team - 1]! };
      const hidden = real ? playMatch(rules, brains, legs) : playSketch(rules, brains);
      const line = record[team - 1]!;
      line.played++;
      if (hiderWins(hidden) === (role === 'hider')) line.won++;
      sum += role === 'hider' ? hidden : 1 - hidden;
    }
    return { score: sum / fixtures.length, record };
  });
  parentPort!.postMessage({ id, result } satisfies Reply<DuelResult[]>);
});
