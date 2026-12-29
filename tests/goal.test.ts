import { beforeAll, expect, it } from 'vitest';
import { Goal } from '../evolution/goal.ts';
import { Biped } from '../sim/biped.ts';
import { initPhysics } from '../sim/rapier.ts';
import { createWorld } from '../sim/simulation.ts';

beforeAll(async () => {
  await initPhysics();
});

it("arrivée au but, elle s'arrête et ne repart pas pour un petit écart", () => {
  const world = createWorld();
  const biped = new Biped(world, { x: 0, z: 0, yaw: 0 });
  const command = { heading: 0, speed: 0 };
  const goal = new Goal(0.6);

  goal.set(2, 0);
  goal.update(biped, command);
  expect(command.speed).toBe(0.6);
  expect(command.heading).toBeCloseTo(Math.PI / 2);

  goal.set(0.3, 0);
  goal.update(biped, command);
  expect(command.speed).toBe(0);

  goal.x = 0.8; // a dérivé un peu
  goal.update(biped, command);
  expect(command.speed).toBe(0);

  goal.x = 1.5; // s'est vraiment éloignée
  goal.update(biped, command);
  expect(command.speed).toBe(0.6);
  world.free();
});
