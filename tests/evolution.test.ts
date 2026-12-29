import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Network } from '../evolution/network.ts';
import { EvolutionStrategy, GeneticAlgorithm, restoreOptimizer, type Optimizer } from '../evolution/optimizer.ts';
import { decodeWeights } from '../evolution/published-run.ts';
import { runWalkTrial } from '../evolution/walk-trial.ts';
import { LEG_SIZES, mirrorInput, Walker } from '../evolution/walker.ts';
import { Biped } from '../sim/biped.ts';
import { initPhysics } from '../sim/rapier.ts';
import { Rng } from '../sim/rng.ts';
import { createWorld } from '../sim/simulation.ts';
import { WalkPool } from '../trainer/walk-pool.ts';
import { RunStore } from '../trainer/run-store.ts';
import { isArchived, Session } from '../trainer/session.ts';

const home = process.cwd();
const temporary = mkdtempSync(join(tmpdir(), 'genetic-'));
beforeAll(async () => {
  await initPhysics();
});
afterAll(() => {
  process.chdir(home);
  rmSync(temporary, { recursive: true });
});

describe.each([
  ['génétique', GeneticAlgorithm],
  ['stratégie d’évolution', EvolutionStrategy],
])('optimiseur : %s', (_, Kind) => {
  const goal = Float32Array.from({ length: 12 }, (_, i) => Math.sin(i));
  const score = (g: Float32Array) => -g.reduce((sum, x, i) => sum + (x - goal[i]!) ** 2, 0);
  const evolve = (o: Optimizer, n: number) => {
    for (let i = 0; i < n; i++) o.tell(o.ask().map(score));
    return o;
  };
  const start = () => Kind.create((rng) => Network.randomWeights([11, 1], rng), { population: 60, seed: 4 });

  it('se rapproche du but', () => {
    const before = score(start().champion());
    expect(score(evolve(start(), 150).champion())).toBeGreaterThan(before * 0.1);
  });

  it('reprend exactement là où il en était', () => {
    const whole = evolve(start(), 20);
    const resumed = evolve(restoreOptimizer(evolve(start(), 10).state()), 10);
    expect(resumed.champion()).toEqual(whole.champion());
  });
});

describe('cerveau des jambes', () => {
  it('le miroir appliqué deux fois redonne la situation de départ', () => {
    const rng = new Rng(2);
    const x = Float32Array.from({ length: LEG_SIZES[0] }, () => rng.gaussian());
    const once = new Float32Array(x.length);
    const twice = new Float32Array(x.length);
    mirrorInput(once, x);
    mirrorInput(twice, once);
    expect(once).not.toEqual(x);
    expect(twice).toEqual(x);
  });

  it('un monde en miroir donne des capteurs en miroir', () => {
    const sense = (side: 1 | -1) => {
      const world = createWorld();
      // En apesanteur : au sol, l'ordre de résolution des contacts brise un peu la symétrie.
      world.gravity = { x: 0, y: 0, z: 0 };
      const biped = new Biped(world, { x: 0, z: 0, yaw: side * 0.4 });
      const walker = new Walker(biped, Network.randomWeights(LEG_SIZES, new Rng(1)));
      biped.goLimp();
      biped.shove(side * 6, 5);
      for (let i = 0; i < 20; i++) world.step();
      walker.command.heading = side * 0.9;
      walker.decide();
      const input = walker.input.slice();
      world.free();
      return input;
    };
    const expected = new Float32Array(LEG_SIZES[0]);
    mirrorInput(expected, sense(1));
    const mirrored = sense(-1);
    // Contacts et horloge exclus : la seconde n'est pas en miroir au même instant.
    for (let i = 0; i < 30; i++) expect(mirrored[i], `entrée ${i}`).toBeCloseTo(expected[i]!, 1);
    expect(mirrored[34]).toBeCloseTo(expected[34]!, 1);
  });

  it('même génome, même graine : même note', () => {
    const weights = Network.randomWeights(LEG_SIZES, new Rng(5));
    expect(runWalkTrial(weights, 'shove', 3, 6)).toEqual(runWalkTrial(weights, 'shove', 3, 6));
  });
});

describe('entraînement', () => {
  it('interrompu puis repris, il donne le même journal et les mêmes champions', async () => {
    process.chdir(temporary);
    const config = {
      createdAt: '2026-01-01T00:00:00.000Z',
      optimizer: 'es',
      population: 8,
      trials: 1,
      seed: 1,
      sizes: LEG_SIZES,
    } as const;
    const two = new WalkPool(2);
    const three = new WalkPool(3);
    const whole = new Session(RunStore.create({ ...config, name: 'entier' }), two);
    for (let i = 0; i < 6; i++) await whole.advance();

    const cut = new Session(RunStore.create({ ...config, name: 'coupe' }), two);
    for (let i = 0; i < 3; i++) await cut.advance();
    cut.save();
    await cut.advance(); // perdue : arrêt brutal après la sauvegarde
    const resumed = new Session(RunStore.open('coupe'), three);
    expect(resumed.generation).toBe(3);
    for (let i = 0; i < 3; i++) await resumed.advance();

    expect(readFileSync('runs/coupe/journal.jsonl', 'utf8')).toBe(readFileSync('runs/entier/journal.jsonl', 'utf8'));
    expect(RunStore.open('coupe').champions()).toEqual(RunStore.open('entier').champions());
    await Promise.all([two.close(), three.close()]);
  }, 60_000);

  it('garde toutes les premières générations', () => {
    const kept = Array.from({ length: 2001 }, (_, g) => g).filter(isArchived);
    expect(kept.slice(0, 13)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 20, 30]);
    expect(kept.length).toBeLessThan(50);
  });

  it('les poids publiés se relisent à l’identique', () => {
    const w = Network.randomWeights([3, 2], new Rng(1));
    expect(decodeWeights(Buffer.from(w.buffer).toString('base64'))).toEqual(w);
  });
});
