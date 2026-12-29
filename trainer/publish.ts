import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { PublishedRun } from '../evolution/published-run.ts';
import type { RunStore } from './run-store.ts';

const TARGET = 'web/public/training';

/** Copie l'historique d'un entraînement vers le site : champions, courbe et réglages. */
export function publishRun(store: RunStore): void {
  const { config } = store;
  const journal = store.journal();
  const lines = new Map(journal.map((l) => [l.generation, l]));
  const run: PublishedRun = {
    name: config.name,
    createdAt: config.createdAt,
    optimizer: config.optimizer,
    population: config.population,
    sizes: [...config.sizes],
    ...(config.from ? { from: config.from } : {}),
    generations: journal.length,
    champions: store.champions().map(({ generation, weights }) => {
      const line = lines.get(generation);
      return {
        generation,
        lesson: line?.lesson ?? '',
        score: round(line?.champion?.score ?? 0),
        success: round(line?.champion?.success ?? 0),
        weights: Buffer.from(weights.buffer, weights.byteOffset, weights.byteLength).toString('base64'),
      };
    }),
    curve: journal.flatMap((l) =>
      l.champion ? [[l.generation, round(l.champion.score), round(l.champion.success)] as [number, number, number]] : [],
    ),
  };
  mkdirSync(TARGET, { recursive: true });
  writeFileSync(join(TARGET, 'marche.json'), JSON.stringify(run));
}

const round = (x: number) => Math.round(x * 1000) / 1000;
