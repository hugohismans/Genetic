import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { PROGRAMS } from '../evolution/lessons.ts';
import type { PublishedChampion, PublishedRun } from '../evolution/published-run.ts';
import type { WalkPool } from './walk-pool.ts';
import type { RunStore } from './run-store.ts';
import { examine } from './session.ts';

const TARGET = 'web/public/training';

/**
 * Copie l'historique d'un entraînement vers le site. Tous les champions repassent le même examen,
 * celui du programme en cours, même s'ils viennent d'une leçon plus ancienne.
 */
export async function publishRun(store: RunStore, pool: WalkPool): Promise<void> {
  const { config } = store;
  const program = config.program ?? 'walk';
  const journal = store.journal();
  const lessons = new Map(journal.map((l) => [l.generation, l.lesson]));
  const champions: PublishedChampion[] = [];
  for (const { generation, weights } of store.champions()) {
    const { score, success } = await examine(pool, weights, PROGRAMS[program].exam);
    champions.push({
      generation,
      lesson: lessons.get(generation) ?? journal.at(-1)?.lesson ?? '',
      score: round(score),
      success: round(success),
      weights: Buffer.from(weights.buffer, weights.byteOffset, weights.byteLength).toString('base64'),
    });
  }
  const run: PublishedRun = {
    name: config.name,
    program,
    createdAt: config.createdAt,
    optimizer: config.optimizer,
    population: config.population,
    sizes: [...config.sizes],
    ...(config.from ? { from: config.from } : {}),
    champions,
  };
  mkdirSync(TARGET, { recursive: true });
  // Le site montre deux cerveaux : les jambes (marche puis terrain) et le relevé.
  writeFileSync(join(TARGET, program === 'rise' ? 'rise.json' : 'legs.json'), JSON.stringify(run));
}

const round = (x: number) => Math.round(x * 1000) / 1000;
