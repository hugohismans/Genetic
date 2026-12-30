/**
 * Fait évoluer cacheurs et chercheurs l'un contre l'autre. Relancer la même commande reprend.
 *   npm run duel
 *   npm run duel -- --name essai --sketch 1000 --generations 1300
 */
import { availableParallelism } from 'node:os';
import { parseArgs } from 'node:util';
import { DuelPool } from './duel-pool.ts';
import { DuelSession } from './duel-session.ts';
import { publishDuel } from './publish-duel.ts';

const { values } = parseArgs({
  options: {
    name: { type: 'string', default: 'cache-cache' },
    population: { type: 'string', default: '128' },
    matches: { type: 'string', default: '8' },
    seed: { type: 'string', default: '1' },
    sketch: { type: 'string', default: '2000' },
    team: { type: 'string', default: '2' },
    generations: { type: 'string', default: '2200' },
    threads: { type: 'string' },
  },
});

const threads = values.threads ? Number(values.threads) : Math.max(1, availableParallelism() - 1);
const pool = new DuelPool(threads);
const session = new DuelSession(
  {
    name: values.name,
    population: Number(values.population),
    matches: Number(values.matches),
    seed: Number(values.seed),
    sketch: Number(values.sketch),
    team: Number(values.team),
  },
  pool,
);
if (session.generation === 0) session.save();
const target = Number(values.generations);
console.log(`« ${values.name} » : générations ${session.generation} à ${target}, ${threads} fils. Ctrl+C pour arrêter.`);

let stopping = false;
process.on('SIGINT', () => {
  if (stopping) process.exit(1);
  stopping = true;
  console.log('Arrêt après cette génération…');
});

const percent = (x: number) => `${Math.round(x * 100)} %`.padStart(5);
let mark = performance.now();
let since = session.generation;
while (session.generation < target && !stopping) {
  const { generation, real, hider, seeker } = await session.advance();
  // En vraie physique, une génération dure longtemps : on sauvegarde plus souvent.
  if (session.generation % (real ? 10 : 50) === 0) session.save();
  if (!hider.versus || !seeker.versus) continue;
  const now = performance.now();
  const pace = (now - mark) / 1000 / (session.generation - since);
  mark = now;
  since = session.generation;
  const { odds, versus } = hider;
  const games = versus.won.map((won, i) => {
    const { seekerField, spareDoor } = odds![i]!;
    return `${i + 1} contre ${i + 1} : cacheur gagne ${percent(won)} (regard ${Math.round((seekerField * 180) / Math.PI)}°, porte ${percent(spareDoor)})`;
  });
  console.log(
    `gén. ${String(generation).padStart(4)}  ${hider.label!.padEnd(15)}${games.join('   ')}   ` +
      `contre les anciens : cacheur ${percent(versus.old)}, chercheur ${percent(seeker.versus.old)}   ${pace.toFixed(1)} s/gén.`,
  );
}
session.save(true);
console.log(`Sauvegardé à la génération ${session.generation}. Examen des champions pour le site…`);
await publishDuel(session.stores, session.odds, pool);
await pool.close();
