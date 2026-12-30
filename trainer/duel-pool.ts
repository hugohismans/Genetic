import { readFileSync } from 'node:fs';
import type { LegWeights } from '../evolution/creature.ts';
import { decodeWeights } from '../evolution/published-run.ts';
import type { Role } from '../sim/hide-and-seek.ts';
import type { DuelResult, DuelTask, Fixture } from './duel-worker.ts';
import { Pool } from './pool.ts';

/** Comment on joue : vraie physique ou pions, et règles d'équilibre. */
export type Rules = Pick<DuelTask, 'real' | 'odds'>;

/** Les jambes figées à la fin de l'étape 3, communes aux deux espèces. */
export function frozenLegs(): LegWeights {
  const file = JSON.parse(readFileSync('web/public/brains/legs.json', 'utf8'));
  return { walk: decodeWeights(file.walk.weights), rise: decodeWeights(file.rise.weights) };
}

/** Le total des parties gagnées et jouées, par taille d'équipe. */
export function tally(results: readonly DuelResult[]): DuelResult['record'] {
  return results[0]!.record.map((_, i) => ({
    won: results.reduce((sum, r) => sum + r.record[i]!.won, 0),
    played: results.reduce((sum, r) => sum + r.record[i]!.played, 0),
  }));
}

export class DuelPool {
  private readonly pool: Pool<DuelTask, DuelResult[]>;

  constructor(threads: number) {
    this.pool = new Pool(threads, new URL('./duel-worker.ts', import.meta.url), frozenLegs());
  }

  /** Bilan de chaque génome sur les mêmes parties. */
  async evaluate(role: Role, genomes: Float32Array[], fixtures: Fixture[], rules: Rules): Promise<DuelResult[]> {
    const chunk = rules.real ? 1 : 4;
    const tasks: DuelTask[] = [];
    for (let i = 0; i < genomes.length; i += chunk) {
      tasks.push({ role, genomes: genomes.slice(i, i + chunk), fixtures, ...rules });
    }
    return (await this.pool.run(tasks)).flat();
  }

  /** Bilan d'un seul génome sur beaucoup de parties. */
  async examine(role: Role, genome: Float32Array, fixtures: Fixture[], rules: Rules): Promise<DuelResult> {
    const tasks = fixtures.map((f): DuelTask => ({ role, genomes: [genome], fixtures: [f], ...rules }));
    const results = (await this.pool.run(tasks)).flat();
    return { score: results.reduce((sum, r) => sum + r.score, 0) / results.length, record: tally(results) };
  }

  close(): Promise<void> {
    return this.pool.close();
  }
}
