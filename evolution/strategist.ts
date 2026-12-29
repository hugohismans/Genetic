import type { V3 } from '../sim/math.ts';
import { canSee, RANGE, type Space, type Viewer } from '../sim/vision.ts';
import { CHASE, PREPARATION, TOP_SPEED, type Role } from '../sim/hide-and-seek.ts';
import { Network } from './network.ts';
import { headingFrom, type Command } from './walker.ts';

/** Décisions par seconde. */
export const STRATEGY_HZ = 6;

const DEGREE = Math.PI / 180;
/** Les yeux, dans le champ de vision ; puis les « moustaches » : les murs proches, tout autour. */
const EYES = [0, 15, -15, 30, -30, 44, -44].map((a) => a * DEGREE);
const WHISKERS = [90, -90, 135, -135, 180].map((a) => a * DEGREE);
const WHISKER_RANGE = 2;
export const RAYS = [
  ...EYES.map((angle) => ({ angle, range: RANGE })),
  ...WHISKERS.map((angle) => ({ angle, range: WHISKER_RANGE })),
];

const SEEN = RAYS.length;
const SELF = SEEN + 6;
const SENSES = SELF + 5;
/** Quatre neurones de mémoire vive, quatre qui oublient lentement. */
const KEEP = [0, 0, 0, 0, 0.8, 0.8, 0.8, 0.8];
const MEMORY = KEEP.length;
export const STRATEGY_SIZES = [SENSES + MEMORY, 24, 2 + MEMORY] as const;

/** Le cap se corrige au plus de `STEER` par décision, et ne s'éloigne jamais du corps de plus de `LEAD` : au-delà, les jambes s'emmêlent. */
const STEER = 30 * DEGREE;
const LEAD = 80 * DEGREE;

/** Ce que le cerveau de la stratégie a besoin de savoir d'un corps. */
export interface Body extends Viewer {
  readonly visible: readonly V3[];
  readonly velocity: V3;
  readonly fallen: boolean;
}

/**
 * Le cerveau de la stratégie. Il ne connaît ni l'arène ni sa position : seulement ce qu'il voit,
 * ce qu'il frôle et ce dont il se souvient. Personne ne lui dit ce qu'est une cachette.
 * Comme pour les jambes, il raisonne aussi dans un miroir : gauche et droite s'apprennent ensemble.
 */
export class Strategist {
  readonly network: Network;
  readonly input = new Float32Array(STRATEGY_SIZES[0]);
  /** Longueur de chaque rayon au dernier regard, dans l'ordre de `RAYS`. */
  readonly rays = new Float32Array(RAYS.length);
  sees = false;
  private readonly topSpeed: number;
  private readonly mirrored = new Float32Array(STRATEGY_SIZES[0]);
  private readonly memory = new Float32Array(MEMORY);
  private readonly mirroredMemory = new Float32Array(MEMORY);
  /** Cap tenu d'une décision à l'autre. Repartir du regard, qui se balance, ferait zigzaguer. */
  private course: number | undefined;
  private readonly ray: V3 = { x: 0, y: 0, z: 0 };

  constructor(weights: Float32Array, role: Role) {
    this.topSpeed = TOP_SPEED[role];
    this.network = new Network(STRATEGY_SIZES, weights);
  }

  /** `frozen` : le chercheur pendant la préparation, immobile et aveugle. */
  decide(command: Command, self: Body, other: Body, space: Space, time: number, frozen: boolean): void {
    if (frozen) {
      this.sees = false;
      this.rays.fill(0);
      this.input.fill(0);
      command.speed = 0;
      return;
    }
    this.sense(self, other, space, time);
    mirrorSenses(this.mirrored, this.input);
    const [turnM, speedM] = this.think(this.mirrored, this.mirroredMemory);
    const [turn, speed] = this.think(this.input, this.memory);
    const heading = headingFrom(self.gaze);
    const lead = (this.course ?? heading) + 0.5 * (turn - turnM) * STEER - heading;
    this.course = heading + Math.max(-LEAD, Math.min(LEAD, Math.atan2(Math.sin(lead), Math.cos(lead))));
    command.heading = this.course;
    const pace = (0.5 * (speed + speedM) + 1) / 2;
    command.speed = pace < 0.2 ? 0 : pace * this.topSpeed;
  }

  private think(input: Float32Array, memory: Float32Array): [number, number] {
    input.set(memory, SENSES);
    const out = this.network.forward(input);
    for (let i = 0; i < MEMORY; i++) memory[i] = KEEP[i]! * memory[i]! + (1 - KEEP[i]!) * out[2 + i]!;
    return [out[0]!, out[1]!];
  }

  private sense(self: Body, other: Body, space: Space, time: number): void {
    const x = this.input.fill(0);
    const heading = headingFrom(self.gaze);
    const sin = Math.sin(heading);
    const cos = Math.cos(heading);
    for (let i = 0; i < RAYS.length; i++) {
      const { angle, range } = RAYS[i]!;
      this.ray.x = Math.sin(heading + angle);
      this.ray.z = Math.cos(heading + angle);
      const free = space.clear(self.eye, this.ray, range);
      this.rays[i] = free;
      x[i] = 1 - free / range;
    }
    this.sees = canSee(self, other.visible, space);
    if (this.sees) {
      const dx = other.eye.x - self.eye.x;
      const dz = other.eye.z - self.eye.z;
      const distance = Math.max(0.01, Math.hypot(dx, dz));
      const gaze = headingFrom(other.gaze) - heading;
      x[SEEN] = 1;
      x[SEEN + 1] = (dx * cos - dz * sin) / distance;
      x[SEEN + 2] = (dx * sin + dz * cos) / distance;
      x[SEEN + 3] = 1 - distance / RANGE;
      x[SEEN + 4] = Math.sin(gaze);
      x[SEEN + 5] = Math.cos(gaze);
    }
    const v = self.velocity;
    x[SELF] = v.x * sin + v.z * cos;
    x[SELF + 1] = v.x * cos - v.z * sin;
    x[SELF + 2] = time < PREPARATION ? 1 : 0;
    x[SELF + 3] = time < PREPARATION ? 1 - time / PREPARATION : 1 - (time - PREPARATION) / CHASE;
    x[SELF + 4] = self.fallen ? 1 : 0;
  }
}

/** Pour chaque rayon, son symétrique (celui de face et celui de dos sont le leur). */
const OPPOSITE = RAYS.map(({ angle }, i) => {
  const found = RAYS.findIndex((r) => Math.abs(r.angle + angle) < 1e-9);
  return found < 0 ? i : found;
});

function mirrorSenses(out: Float32Array, x: Float32Array): void {
  out.set(x);
  for (let i = 0; i < OPPOSITE.length; i++) out[i] = x[OPPOSITE[i]!]!;
  out[SEEN + 1] = -x[SEEN + 1]!;
  out[SEEN + 4] = -x[SEEN + 4]!;
  out[SELF + 1] = -x[SELF + 1]!;
}
