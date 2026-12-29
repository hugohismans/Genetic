/**
 * Entraîne un cerveau : la marche (walk), le terrain (terrain) ou le relevé (rise). Relancer la même commande reprend là où on s'était arrêté.
 *   npm run train -- --name marche
 *   npm run train -- --name variante --from marche --at 400   (repart d'une ancienne génération)
 *   npm run train -- --name terrain --program terrain --from marche
 *   npm run train -- --list
 */
import { availableParallelism } from 'node:os';
import { parseArgs } from 'node:util';
import { PROGRAMS, type ProgramId } from '../evolution/lessons.ts';
import { LEG_SIZES } from '../evolution/walker.ts';
import { Pool } from './pool.ts';
import { publishRun } from './publish.ts';
import { listRuns, RunStore } from './run-store.ts';
import { Session } from './session.ts';

const { values } = parseArgs({
  options: {
    name: { type: 'string', default: 'marche' },
    program: { type: 'string' },
    from: { type: 'string' },
    at: { type: 'string' },
    optimizer: { type: 'string', default: 'es' },
    population: { type: 'string', default: '256' },
    trials: { type: 'string' },
    seed: { type: 'string', default: '1' },
    generations: { type: 'string', default: '1000' },
    threads: { type: 'string' },
    list: { type: 'boolean', default: false },
  },
});

if (values.list) {
  for (const name of listRuns()) {
    const run = RunStore.open(name);
    const { createdAt, optimizer, population, from } = run.config;
    const last = run.journal().findLast((l) => l.champion);
    console.log(
      `${name} : ${createdAt.slice(0, 10)}, ${optimizer}, ${population} individus, ` +
        `${run.journal().length} générations` +
        (from ? `, issu de ${from.run} à la génération ${from.generation}` : '') +
        (last ? `, ${percent(last.champion!.success)} de réussite à l'examen` : ''),
    );
  }
  process.exit();
}

if (values.program && !(values.program in PROGRAMS)) {
  throw new Error(`--program doit valoir ${Object.keys(PROGRAMS).join(', ')}`);
}
const asked = values.program as ProgramId | undefined;
/** Le terrain a quatre situations : une de chaque par individu. */
const trialsFor = (program: ProgramId) => Number(values.trials ?? (program === 'terrain' ? 4 : 2));

const store = openOrCreate();
const threads = values.threads ? Number(values.threads) : Math.max(1, availableParallelism() - 1);
const pool = new Pool(threads);
const session = new Session(store, pool);
if (session.generation === 0) session.save();

const target = Number(values.generations);
console.log(`« ${store.config.name} » : générations ${session.generation} à ${target}, ${threads} fils. Ctrl+C pour arrêter.`);

let stopping = false;
process.on('SIGINT', () => {
  if (stopping) process.exit(1);
  stopping = true;
  console.log('Arrêt après cette génération…');
});

const SAVE_EVERY = 25;
const start = performance.now();
const first = session.generation;
while (session.generation < target && !stopping) {
  const line = await session.advance();
  if (session.generation % SAVE_EVERY === 0) session.save();
  if (!line.champion || line.generation % 10 !== 0) continue;
  const pace = (performance.now() - start) / 1000 / (session.generation - first);
  const { lessons } = PROGRAMS[store.config.program ?? 'walk'];
  const lesson = lessons.find((l) => l.id === line.lesson)!;
  console.log(
    `gén. ${String(line.generation).padStart(4)}  ${lesson.label.padEnd(24)}` +
      `examen : note ${line.champion.score.toFixed(2)}  chutes ${percent(line.champion.fell).padStart(5)}  ` +
      `réussite ${percent(line.champion.success).padStart(5)}  ${pace.toFixed(1)} s/gén.`,
  );
}
session.save();
console.log(`Sauvegardé à la génération ${session.generation}. Copie des champions pour le site…`);
await publishRun(store, pool);
await pool.close();

function openOrCreate(): RunStore {
  const name = values.name;
  if (RunStore.exists(name)) {
    if (values.from) throw new Error(`« ${name} » existe déjà : choisir un autre --name pour bifurquer.`);
    return RunStore.open(name);
  }
  const createdAt = new Date().toISOString();
  if (values.from) {
    const origin = RunStore.open(values.from);
    const point = origin.loadCheckpoint(values.at ? Number(values.at) : undefined);
    const before = origin.config.program ?? 'walk';
    const program = asked ?? before;
    if (program !== before) point.lesson = 0;
    const branch = RunStore.create({
      ...origin.config,
      name,
      createdAt,
      program,
      seed: Number(values.seed),
      trials: trialsFor(program),
      from: { run: values.from, generation: point.generation },
    });
    for (const line of origin.journal()) if (line.generation < point.generation) branch.log(line);
    for (const c of origin.champions()) {
      if (c.generation < point.generation) branch.saveChampion(c.generation, c.weights);
    }
    branch.saveCheckpoint(point);
    return branch;
  }
  if (values.optimizer !== 'ga' && values.optimizer !== 'es') throw new Error('--optimizer doit valoir ga ou es');
  const program = asked ?? 'walk';
  return RunStore.create({
    name,
    createdAt,
    program,
    optimizer: values.optimizer,
    population: Number(values.population),
    trials: trialsFor(program),
    seed: Number(values.seed),
    sizes: LEG_SIZES,
  });
}

function percent(x: number): string {
  return `${Math.round(x * 100)} %`;
}
