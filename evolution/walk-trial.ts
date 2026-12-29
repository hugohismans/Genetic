import { Biped } from '../sim/biped.ts';
import { Rng } from '../sim/rng.ts';
import { createCrate, createWorld, DT, STEPS_PER_DECISION } from '../sim/simulation.ts';
import { createHill } from '../sim/ramp.ts';
import { Goal } from './goal.ts';
import { headingOf, Walker, type Command } from './walker.ts';

export type WalkLesson = 'stand' | 'walk' | 'steer' | 'shove' | 'terrain';

/** Une leçon de terrain fait tourner ces situations, une graine chacune. */
export const SITUATIONS = ['steer', 'shove', 'hill', 'crate', 'goal'] as const;
type Situation = 'stand' | 'walk' | (typeof SITUATIONS)[number];

const DEGREE = Math.PI / 180;
/** Pentes rencontrées à l'entraînement. */
export const SLOPES = [5 * DEGREE, 28 * DEGREE] as const;

/** Donne des ordres changeants, tirés de la graine. */
export class Orders {
  private readonly rng: Rng;
  private readonly lesson: Situation;
  private nextChange = 0;

  constructor(lesson: Situation, rng: Rng) {
    this.lesson = lesson;
    this.rng = rng;
  }

  update(time: number, command: Command): void {
    if (time < this.nextChange) return;
    const { rng, lesson } = this;
    const first = this.nextChange === 0;
    this.nextChange = time + rng.range(2, 4);
    if (lesson === 'stand') return;
    if (lesson !== 'steer' && lesson !== 'shove') {
      this.nextChange = Infinity;
      command.speed = rng.range(0.4, 0.8);
      return;
    }
    command.heading += rng.range(-1, 1) * (first ? 0.6 : Math.PI / 2);
    command.speed = rng.next() < 0.12 ? 0 : rng.range(0.4, 0.9);
  }
}

export interface TrialResult {
  /** Récompense moyenne sur la durée prévue ; tomber fait perdre tout le reste. */
  score: number;
  fell: boolean;
  /** 1 = vitesse demandée exactement suivie, 0 = ne bouge pas. */
  tracking: number;
  success: boolean;
}

export function runWalkTrial(
  weights: Float32Array,
  asked: WalkLesson,
  seed: number,
  seconds: number,
  slope?: number,
): TrialResult {
  const lesson: Situation = asked === 'terrain' ? SITUATIONS[seed % SITUATIONS.length]! : asked;
  const rng = new Rng(seed);
  const world = createWorld(true);
  const yaw = rng.range(-Math.PI, Math.PI);
  const biped = new Biped(world, { x: 0, z: 0, yaw });
  const walker = new Walker(biped, weights);
  walker.command.heading = yaw;
  const orders = new Orders(lesson, rng);
  if (lesson === 'hill' || lesson === 'crate') {
    // L'obstacle est droit devant, un peu décalé et de biais.
    const ahead = lesson === 'hill' ? rng.range(0.6, 1.2) : rng.range(0.7, 1.5);
    const aside = rng.range(-0.15, 0.15);
    const at = {
      x: Math.sin(yaw) * ahead + Math.cos(yaw) * aside,
      z: Math.cos(yaw) * ahead - Math.sin(yaw) * aside,
      yaw: yaw + rng.range(-0.2, 0.2),
    };
    if (lesson === 'crate') createCrate(world, at, rng.range(3, 7));
    else {
      const angle = slope ?? rng.range(...SLOPES);
      const height = rng.range(0.3, 0.9);
      createHill(world, { ...at, slope: angle, height, width: 4, top: rng.range(0.6, 1.5), descent: true });
    }
  }
  // Rejoindre un point, s'y arrêter vraiment, puis en rejoindre un autre.
  const goal = lesson === 'goal' ? new Goal(rng.range(0.5, 0.8)) : null;
  let nextGoal = 0;
  const previous = new Float32Array(walker.action.length);
  const total = Math.round(seconds / (DT * STEPS_PER_DECISION));
  let nextShove = lesson === 'shove' ? rng.range(1.5, 3) : Infinity;
  let vx = 0;
  let vz = 0;
  let reward = 0;
  let tracked = 0;
  let done = 0;

  // Petit déséquilibre de départ, pour qu'une posture figée ne suffise pas.
  const lean = rng.range(0, 2 * Math.PI);
  biped.shove(2 * Math.sin(lean), 2 * Math.cos(lean));

  for (; done < total; done++) {
    const time = done * DT * STEPS_PER_DECISION;
    if (goal) {
      if (time >= nextGoal) {
        const p = biped.bodies[0]!.translation();
        const toward = rng.range(-Math.PI, Math.PI);
        const distance = rng.range(0.6, 1.8);
        goal.set(p.x + distance * Math.sin(toward), p.z + distance * Math.cos(toward));
        nextGoal = time + 0.6 * seconds;
      }
      goal.update(biped, walker.command);
    } else {
      orders.update(time, walker.command);
    }
    if (time >= nextShove) {
      const side = rng.range(0, 2 * Math.PI);
      const force = rng.range(2, 8);
      biped.shove(force * Math.sin(side), force * Math.cos(side));
      nextShove = time + rng.range(2, 4);
    }
    walker.decide();
    for (let s = 0; s < STEPS_PER_DECISION; s++) world.step();
    if (biped.hasFallen()) break;

    // Vitesse lissée : on juge l'allure, pas le balancement du torse.
    const v = biped.bodies[0]!.linvel();
    vx += (v.x - vx) * 0.1;
    vz += (v.z - vz) * 0.1;
    const { heading, speed } = walker.command;
    const miss = Math.hypot(vx - speed * Math.sin(heading), vz - speed * Math.cos(heading));
    const track = Math.max(-1, 1 - miss / Math.max(speed, 0.4));
    let effort = 0;
    for (let i = 0; i < previous.length; i++) {
      const change = walker.action[i]! - previous[i]!;
      effort += change * change + 0.1 * walker.action[i]! ** 2;
      previous[i] = walker.action[i]!;
    }
    tracked += track;
    reward +=
      0.5 + track + 0.3 * Math.cos(heading - headingOf(biped)) - (0.3 * effort) / previous.length;
  }
  const missed = goal !== null && !goal.reached;
  world.free();
  const fell = done < total;
  const tracking = done > 0 ? tracked / done : 0;
  return { score: reward / total, fell, tracking, success: !fell && !missed && tracking > 0.4 };
}
