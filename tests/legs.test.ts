import { beforeAll, describe, expect, it } from 'vitest';
import { Legs } from '../evolution/legs.ts';
import { PROGRAMS, runTrial } from '../evolution/lessons.ts';
import { Network } from '../evolution/network.ts';
import { LEG_SIZES } from '../evolution/walker.ts';
import { Biped } from '../sim/biped.ts';
import { createHill } from '../sim/ramp.ts';
import { initPhysics } from '../sim/rapier.ts';
import { Rng } from '../sim/rng.ts';
import { createWorld } from '../sim/simulation.ts';
import { STAND_POSE, TORSO_Y } from '../sim/spec.ts';

beforeAll(async () => {
  await initPhysics();
});

const weights = (seed: number) => Network.randomWeights(LEG_SIZES, new Rng(seed));

it('la stature est la même sur un sommet que sur le plat', () => {
  const world = createWorld();
  createHill(world, { x: 0, z: -2, yaw: 0, slope: 0.4, height: 0.5, width: 3, top: 3, descent: true });
  const biped = new Biped(world, { x: 0, z: 0, yaw: 0 });
  for (const body of biped.bodies) {
    const p = body.translation();
    body.setTranslation({ x: p.x, y: p.y + 0.5, z: p.z }, true);
  }
  biped.setTargets(STAND_POSE);
  for (let i = 0; i < 30; i++) world.step();
  expect(biped.torsoHeight()).toBeGreaterThan(TORSO_Y + 0.4);
  expect(Math.abs(biped.stature() - TORSO_Y)).toBeLessThan(0.06);
  world.free();
});

describe('aiguillage', () => {
  const fall = (rise: boolean) => {
    const world = createWorld();
    const biped = new Biped(world, { x: 0, z: 0, yaw: 0 });
    const legs = new Legs(biped, weights(1), rise ? weights(2) : undefined);
    const before = legs.active;
    biped.shove(0, 40);
    for (let i = 0; i < 90; i++) {
      legs.decide();
      world.step();
      world.step();
    }
    const result = { switched: legs.active !== before, rising: legs.rising };
    world.free();
    return result;
  };
  it('à terre, le réseau de relevé prend la main', () => {
    expect(fall(true)).toEqual({ switched: true, rising: true });
  });
  it('sans lui, la marche garde les commandes', () => {
    expect(fall(false)).toEqual({ switched: false, rising: false });
  });
});

it("l'examen de relevé se passe sans aide", () => {
  expect(PROGRAMS.rise.exam).not.toHaveProperty('help');
  const w = weights(3);
  expect(runTrial(w, 'rise', 1, 3)).toEqual(runTrial(w, 'rise', 1, 3, 0));
  expect(runTrial(w, 'rise', 1, 3)).not.toEqual(runTrial(w, 'rise', 1, 3, 0.6));
});
