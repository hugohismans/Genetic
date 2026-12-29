import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Biped, PROPRIOCEPTION_SIZE } from '../sim/biped.ts';
import { initPhysics, type World } from '../sim/rapier.ts';
import { createWorld } from '../sim/simulation.ts';
import { MOTORS, STAND_POSE } from '../sim/spec.ts';

beforeAll(async () => {
  await initPhysics();
});

let world: World;
beforeEach(() => {
  world = createWorld();
});
afterEach(() => {
  world.free();
});

/** Sans pesanteur et loin du sol, seuls les moteurs agissent. */
function floating(): Biped {
  world.gravity = { x: 0, y: 0, z: 0 };
  const biped = new Biped(world, { x: 0, z: 0, yaw: 0.8 });
  for (const body of biped.bodies) {
    const p = body.translation();
    body.setTranslation({ x: p.x, y: p.y + 5, z: p.z }, true);
  }
  return biped;
}

describe('articulations', () => {
  it.each(MOTORS.map((m, i) => [m.name, i] as const))('%s atteint son angle dans les deux sens', (_, i) => {
    const biped = floating();
    const m = MOTORS[i]!;
    for (const target of [m.min * 0.6, m.max * 0.6]) {
      const targets = MOTORS.map(() => 0);
      targets[i] = target;
      biped.setTargets(targets);
      for (let s = 0; s < 180; s++) world.step();
      biped.sense();
      MOTORS.forEach((_, k) => expect(biped.angles[k]).toBeCloseTo(targets[k]!, 1));
    }
  });

  it('ne dépassent pas leurs limites, même brutalisées', () => {
    const biped = floating();
    biped.goLimp();
    let worst = 0;
    for (let s = 0; s < 400; s++) {
      if (s % 80 === 0) biped.body('footL').applyImpulse({ x: 1, y: 2, z: s % 160 ? 3 : -3 }, true);
      world.step();
      biped.sense();
      MOTORS.forEach((m, i) => {
        worst = Math.max(worst, biped.angles[i]! - m.max, m.min - biped.angles[i]!);
      });
    }
    expect(worst).toBeLessThan(0.25);
  });
});

describe('capteurs', () => {
  it('debout, puis couché', () => {
    const biped = new Biped(world, { x: 0, z: 0, yaw: 2 });
    const senses = new Float32Array(PROPRIOCEPTION_SIZE);
    biped.setTargets(STAND_POSE);
    for (let s = 0; s < 60; s++) world.step();
    biped.proprioception(senses);
    expect(senses.every(Number.isFinite)).toBe(true);
    expect(senses[21]).toBeGreaterThan(0.95);
    expect([...senses.slice(-2)]).toEqual([1, 1]);
    expect(biped.hasFallen()).toBe(false);

    biped.goLimp();
    biped.shove(0, 25);
    for (let s = 0; s < 240; s++) world.step();
    expect(biped.hasFallen()).toBe(true);
  });

  it('en appui, les pieds ne patinent pas', () => {
    const biped = new Biped(world, { x: 0, z: 0, yaw: 0 });
    biped.setTargets(STAND_POSE);
    for (let s = 0; s < 30; s++) world.step();
    const before = biped.body('footL').translation();
    for (let s = 0; s < 120; s++) world.step();
    const after = biped.body('footL').translation();
    expect(Math.hypot(after.x - before.x, after.z - before.z)).toBeLessThan(0.012);
  });
});
