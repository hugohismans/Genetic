import { Biped } from '../sim/biped.ts';
import { Rng } from '../sim/rng.ts';
import { createWorld, DT, STEPS_PER_DECISION } from '../sim/simulation.ts';
import { TORSO_Y } from '../sim/spec.ts';
import { Walker } from './walker.ts';
import type { TrialResult } from './walk-trial.ts';

/**
 * Fait tomber la créature n'importe comment, puis note comment elle se relève.
 * `help` : part de son poids soulevée par la tête, pour débuter. L'examen se passe toujours à 0.
 */
export function runRiseTrial(weights: Float32Array, seed: number, seconds: number, help = 0): TrialResult {
  const rng = new Rng(seed);
  const world = createWorld(true);
  const biped = new Biped(world, { x: 0, z: 0, yaw: rng.range(-Math.PI, Math.PI) });
  biped.goLimp();
  const side = rng.range(0, 2 * Math.PI);
  biped.shove(28 * Math.sin(side), 28 * Math.cos(side));
  for (let i = 0; i < 80; i++) world.step();

  const walker = new Walker(biped, weights, 'full');
  const total = Math.round(seconds / (DT * STEPS_PER_DECISION));
  const last = 1 / (DT * STEPS_PER_DECISION);
  const weight = biped.mass() * 9.81;
  let reward = 0;
  let steady = 0;
  let highest = 0;
  for (let i = 0; i < total; i++) {
    walker.decide();
    for (let s = 0; s < STEPS_PER_DECISION; s++) {
      if (help > 0) biped.lift(help * weight * DT);
      world.step();
    }
    // Hauteur au-dessus des pieds : assis, les pieds devant soi, on n'a encore rien gagné.
    const height = Math.max(0, Math.min(1, biped.stature() / TORSO_Y));
    const standing = biped.isStanding();
    highest = Math.max(highest, height * Math.max(0, biped.uprightness()));
    steady = standing ? steady + 1 : 0;
    const v = biped.bodies[0]!.linvel();
    const drift = Math.min(1, Math.hypot(v.x, v.y, v.z));
    reward += 0.5 * biped.uprightness() + height + (standing ? 2 - drift : 0);
  }
  world.free();
  const success = steady >= last;
  return { score: reward / total + highest, fell: !success, tracking: steady / total, success };
}
