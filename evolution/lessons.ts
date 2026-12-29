import { runRiseTrial } from './rise-trial.ts';
import { runWalkTrial, type TrialResult, type WalkLesson } from './walk-trial.ts';

export type { TrialResult };
export type LessonId = WalkLesson | 'rise';

export interface Lesson {
  id: LessonId;
  label: string;
  seconds: number;
  /** Part d'essais réussis à partir de laquelle on passe à la leçon suivante. */
  passAt: number;
}

export interface Program {
  lessons: readonly Lesson[];
  /** Le même examen à toutes les générations : la courbe reste comparable. */
  exam: { lesson: LessonId; seconds: number };
}

/** Ce qu'un entraînement peut enseigner. Chaque programme produit un cerveau. */
export const PROGRAMS = {
  walk: {
    lessons: [
      { id: 'stand', label: 'Tenir debout', seconds: 8, passAt: 0.8 },
      { id: 'walk', label: 'Avancer', seconds: 8, passAt: 0.8 },
      { id: 'steer', label: 'Suivre une direction', seconds: 12, passAt: 0.9 },
      { id: 'shove', label: 'Encaisser des poussées', seconds: 12, passAt: Infinity },
    ],
    exam: { lesson: 'steer', seconds: 12 },
  },
  terrain: {
    lessons: [{ id: 'terrain', label: 'Rampes, caisses et poussées', seconds: 10, passAt: Infinity }],
    exam: { lesson: 'terrain', seconds: 10 },
  },
  rise: {
    lessons: [{ id: 'rise', label: 'Se relever', seconds: 6, passAt: Infinity }],
    exam: { lesson: 'rise', seconds: 6 },
  },
} as const satisfies Record<string, Program>;
export type ProgramId = keyof typeof PROGRAMS;

export function runTrial(weights: Float32Array, lesson: LessonId, seed: number, seconds: number): TrialResult {
  return lesson === 'rise' ? runRiseTrial(weights, seed, seconds) : runWalkTrial(weights, lesson, seed, seconds);
}
