/**
 * Mesure la vitesse de simulation, puis en déduit la durée des entraînements :
 *   npm run bench                 (environ une minute)
 *   npm run bench -- --variant scalar | simd | deterministic
 */
import { availableParallelism, cpus } from 'node:os';
import { parseArgs } from 'node:util';
import { Worker } from 'node:worker_threads';
import { initPhysics, type Rapier } from '../sim/rapier.ts';
import { STEP_HZ } from '../sim/simulation.ts';
import { runScene, SCENES, type Measure, type SceneName } from './bench-scenes.ts';

const { values } = parseArgs({
  options: {
    variant: { type: 'string' },
    seconds: { type: 'string', default: '4' },
  },
});
const seconds = Number(values.seconds);
const EPISODE = 10;
const names = Object.keys(SCENES) as SceneName[];
const n = (x: number) => Math.round(x).toLocaleString('fr-FR');
const rate = (m: Measure) => m.steps / m.seconds;

if (values.variant) {
  const variants: Record<string, () => Promise<unknown>> = {
    scalar: () => import('@dimforge/rapier3d-compat'),
    simd: () => import('@dimforge/rapier3d-simd-compat'),
    deterministic: () => import('@dimforge/rapier3d-deterministic-compat'),
  };
  const load = variants[values.variant];
  if (!load) throw new Error(`Variante inconnue : ${values.variant}`);
  await initPhysics(load as () => Promise<{ default: Rapier }>);
  for (const name of names) {
    runScene(name, 1, 2);
    console.log(`${values.variant}  ${SCENES[name].label} : ${n(rate(runScene(name, seconds, EPISODE)))} pas/s`);
  }
  process.exit();
}

console.log(`${cpus()[0]?.model.trim()}, ${availableParallelism()} fils, Node ${process.version}\n`);

await initPhysics();
runScene('walk', 1, 2);
console.log('Un seul fil, 1 bipède');
console.log(`  physique seule               ${n(rate(runScene('walk', seconds, EPISODE, false)))} pas/s`);
console.log(`  avec capteurs et réseau      ${n(rate(runScene('walk', seconds, EPISODE)))} pas/s`);
const churn = runScene('walk', 2, 1 / STEP_HZ, false);
console.log(`  créer et détruire un monde   ${((churn.seconds / churn.episodes) * 1000).toFixed(2)} ms\n`);

async function parallel(scene: SceneName, threads: number): Promise<number> {
  const workers = Array.from(
    { length: threads },
    () =>
      new Worker(new URL('./bench-worker.ts', import.meta.url), {
        workerData: { scene, seconds, episode: EPISODE },
      }),
  );
  const next = (w: Worker) =>
    new Promise<unknown>((resolve, reject) => {
      w.once('message', resolve);
      w.once('error', reject);
    });
  await Promise.all(workers.map(next));
  const results = workers.map(next);
  workers.forEach((w) => w.postMessage('go'));
  const measures = (await Promise.all(results)) as Measure[];
  return measures.reduce((sum, m) => sum + rate(m), 0);
}

const max = availableParallelism();
const counts = [...new Set([1, Math.ceil(max / 2), Math.max(1, max - 1), max])].sort((a, b) => a - b);
console.log('Passage à l’échelle (marche, avec réseau)');
const byThreads = new Map<number, number>();
for (const count of counts) {
  const r = await parallel('walk', count);
  byThreads.set(count, r);
  console.log(`  ${String(count).padStart(2)} fils   ${n(r).padStart(9)} pas/s   ×${(r / byThreads.get(1)!).toFixed(1)}`);
}
const best = [...byThreads].reduce((a, b) => (b[1] > a[1] ? b : a))[0];

console.log(`\nPar scène, sur ${best} fils`);
const rates = {} as Record<SceneName, number>;
for (const name of names) {
  rates[name] = name === 'walk' ? byThreads.get(best)! : await parallel(name, best);
  console.log(`  ${SCENES[name].label.padEnd(44)}${n(rates[name]).padStart(8)} pas/s   (${n(rates[name] / STEP_HZ)}× le temps réel)`);
}

/** Pire cas : aucun épisode n'est écourté par une chute. */
const plans: { label: string; scene: SceneName; matches: number; seconds: number; generations: number }[] = [
  { label: 'Marche : 256 individus × 4 essais de 10 s', scene: 'walk', matches: 256 * 4, seconds: 10, generations: 1000 },
  { label: '1 c. 1 : 2×64 individus, 6 matchs de 30 s', scene: 'duel', matches: 128 * 6, seconds: 30, generations: 500 },
  { label: '2 c. 2 : 2×64 individus, 6 matchs de 40 s', scene: 'tools', matches: 128 * 6, seconds: 40, generations: 500 },
];
console.log('\nDurées déduites de ces mesures (borne haute, sans chute anticipée)');
for (const p of plans) {
  const perGeneration = (p.matches * p.seconds * STEP_HZ) / rates[p.scene];
  console.log(
    `  ${p.label.padEnd(44)}${perGeneration.toFixed(0).padStart(5)} s/génération, ` +
      `${((perGeneration * p.generations) / 3600).toFixed(1)} h pour ${p.generations} générations`,
  );
}
