import { readFileSync } from 'node:fs';
import { beforeAll, expect, it } from 'vitest';
import { Legs } from '../evolution/legs.ts';
import { decodeWeights, type PublishedRun } from '../evolution/published-run.ts';
import { initPhysics } from '../sim/rapier.ts';
import { Biped } from '../sim/biped.ts';
import { createHill } from '../sim/ramp.ts';
import { createWorld, Simulation } from '../sim/simulation.ts';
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

it('les jambes figées sont celles que montre le site', () => {
  const frozen = JSON.parse(readFileSync('web/public/brains/legs.json', 'utf8'));
  expect(decodeWeights(frozen.walk.weights)).toEqual(latest('legs'));
  expect(decodeWeights(frozen.rise.weights)).toEqual(latest('rise'));
});

it('elle franchit un mur de 1,2 m par une rampe de 20°, chute et relevé compris', () => {
  const walk = latest('legs');
  const rise = latest('rise');
  const slope = (20 * Math.PI) / 180;
  const height = 1.2;
  const edge = 1 + height / Math.tan(slope) + 0.2;
  let crossed = 0;
  for (let k = 0; k < 5; k++) {
    const world = createWorld(true);
    const biped = new Biped(world, { x: 0, z: 0, yaw: 0.1 * (k - 2) });
    createHill(world, { x: 0, z: 1, yaw: 0, slope, height, width: 2.4, top: 0.2, descent: false });
    const legs = new Legs(biped, walk, rise);
    legs.command.speed = 0.65;
    for (let i = 0; i < 30 * 60; i++) {
      const p = biped.bodies[0]!.translation();
      if (p.z > edge + 1 && biped.isStanding() && biped.torsoHeight() < 1) {
        crossed++;
        break;
      }
      legs.command.heading = Math.atan2(-p.x, edge + 1.5 - p.z);
      if (i % 2 === 0) legs.decide();
      world.step();
    }
    world.free();
  }
  expect(crossed).toBeGreaterThanOrEqual(4);
}, 30_000);
