import { beforeAll, describe, expect, it } from 'vitest';
import { REFLEXES } from '../sim/controllers.ts';
import { initPhysics } from '../sim/rapier.ts';
import { Rng } from '../sim/rng.ts';
import { Simulation, type SimulationOptions } from '../sim/simulation.ts';

beforeAll(async () => {
  await initPhysics();
});

function play(options: SimulationOptions, steps = 600): string {
  const sim = new Simulation(options);
  for (let i = 0; i < steps; i++) {
    if (i === 100) sim.shove(20);
    sim.step();
  }
  const print = sim.fingerprint();
  sim.dispose();
  return print;
}

describe('déterminisme', () => {
  it.each(REFLEXES)('même graine, même résultat au bit près (%s)', (reflex) => {
    const first = play({ seed: 7, control: reflex });
    play({ seed: 99, control: 'wiggle' }, 50);
    expect(play({ seed: 7, control: reflex })).toBe(first);
  });

  it('une autre graine donne un autre mouvement', () => {
    expect(play({ seed: 7, control: 'wiggle' })).not.toBe(play({ seed: 8, control: 'wiggle' }));
  });

  it('le générateur aléatoire reprend là où il en était', () => {
    const rng = new Rng(3);
    for (let i = 0; i < 10; i++) rng.next();
    const copy = new Rng(rng.state);
    for (let i = 0; i < 100; i++) expect(copy.next()).toBe(rng.next());
  });
});

describe('main', () => {
  const down = { x: 0, y: -1, z: 0 };

  it('soulève une caisse, la promène et la repose', () => {
    const sim = new Simulation({ seed: 1, control: 'pose' });
    sim.step();
    const crate = sim.crates[0]!;
    const { x, z } = crate.translation();
    expect(sim.grab({ x, y: 5, z }, down)).not.toBeNull();
    expect(sim.heldCreature).toBeUndefined();
    sim.drag({ x: 2, y: 1.5, z: -2 });
    for (let i = 0; i < 240; i++) sim.step();
    expect(crate.translation().y).toBeGreaterThan(0.8);
    sim.release();
    for (let i = 0; i < 180; i++) sim.step();
    expect(crate.translation().y).toBeLessThan(0.4);
    expect(Math.hypot(crate.translation().x - 2, crate.translation().z + 2)).toBeLessThan(1);
    sim.dispose();
  });

  it('soulève la créature entière', () => {
    const sim = new Simulation({ seed: 1, control: 'limp' });
    sim.step();
    expect(sim.grab({ x: 0, y: 5, z: 0.02 }, down)).not.toBeNull();
    expect(sim.heldCreature).toBe(sim.biped);
    sim.drag({ x: 0, y: 2.5, z: 0 });
    for (let i = 0; i < 240; i++) sim.step();
    for (const body of sim.biped.bodies) expect(body.translation().y).toBeGreaterThan(0.5);
    sim.dispose();
  });

  it("ne saisit ni le sol ni le vide", () => {
    const sim = new Simulation({ seed: 1, control: 'pose' });
    sim.step();
    expect(sim.grab({ x: 4, y: 5, z: 4 }, down)).toBeNull();
    expect(sim.grab({ x: 0, y: 5, z: 0 }, { x: 0, y: 1, z: 0 })).toBeNull();
    sim.dispose();
  });
});
