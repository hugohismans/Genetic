/**
 * Commandes sans cerveau, pour vérifier le corps avant l'apprentissage.
 * Aucune ne réagit à ce qui arrive : ce ne sont pas des comportements appris.
 */
import type { Biped } from './biped.ts';
import { Rng } from './rng.ts';
import { MOTORS, STAND_POSE } from './spec.ts';

export const REFLEXES = ['limp', 'pose', 'wiggle'] as const;
export type Reflex = (typeof REFLEXES)[number];

export type Controller = (biped: Biped, time: number) => void;

export function createReflex(reflex: Reflex, rng: Rng): Controller {
  if (reflex === 'limp') return (biped) => biped.goLimp();
  if (reflex === 'pose') return (biped) => biped.setTargets(STAND_POSE);

  const waves = MOTORS.map((m, i) => ({
    center: STAND_POSE[i]!,
    amplitude: (m.max - m.min) * rng.range(0.1, 0.35),
    pulse: rng.range(3, 9),
    phase: rng.range(0, Math.PI * 2),
  }));
  const targets = new Float32Array(MOTORS.length);
  return (biped, time) => {
    const ramp = Math.min(1, time);
    waves.forEach((w, i) => {
      targets[i] = w.center + ramp * w.amplitude * Math.sin(w.pulse * time + w.phase);
    });
    biped.setTargets(targets);
  };
}
