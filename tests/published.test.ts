import { readFileSync } from 'node:fs';
import { beforeAll, expect, it } from 'vitest';
import { Legs } from '../evolution/legs.ts';
import { decodeWeights, type PublishedRun } from '../evolution/published-run.ts';
import { initPhysics } from '../sim/rapier.ts';
import { Simulation } from '../sim/simulation.ts';
import { Guide } from '../web/src/guide.ts';

/** Contrôle des cerveaux réellement en ligne, avec les règles réelles du site. */
const latest = (name: string) => {
  const run = JSON.parse(readFileSync(`web/public/training/${name}.json`, 'utf8')) as PublishedRun;
  return decodeWeights(run.champions.at(-1)!.weights);
};

beforeAll(async () => {
  await initPhysics();
});

it('la créature rejoint le drapeau et y reste, sans tourner autour', () => {
  const walk = latest('legs');
  const rise = latest('rise');
  let settled = 0;
  const places = [
    [-1.2, 1.8],
    [0.2, 2.5],
    [2.5, 2.5],
    [-2.8, 1.5],
    [3.2, -0.5],
  ] as const;
  for (const [x, z] of places) {
    let guide!: Guide;
    const sim = new Simulation({
      seed: 1,
      control: (biped, rng) => {
        const legs = new Legs(biped, walk, rise);
        guide = new Guide(rng);
        guide.place(x, z);
        return (_, time) => {
          guide.update(biped, legs.command, time);
          legs.decide();
        };
      },
    });
    let near = 0;
    for (let i = 0; i < 20 * 60; i++) {
      sim.step();
      if (i >= 12 * 60 && guide.flag.distance(sim.biped) < 1.1) near++;
    }
    if (near === 8 * 60) settled++;
    sim.dispose();
  }
  // Une chute malchanceuse est tolérée.
  expect(settled).toBeGreaterThanOrEqual(places.length - 1);
}, 30_000);
