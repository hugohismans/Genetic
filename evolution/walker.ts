import { PROPRIOCEPTION_SIZE, type Biped } from '../sim/biped.ts';
import { DT, STEPS_PER_DECISION } from '../sim/simulation.ts';
import { MOTORS, MOTOR_COUNT, STAND_POSE, stopsOf } from '../sim/spec.ts';
import { Network } from './network.ts';

/** Ce qu'on demande aux jambes : un cap dans le monde (0 = +Z) et une vitesse en m/s. */
export interface Command {
  heading: number;
  speed: number;
}

export const MAX_SPEED = 1;
/** Cadence de l'horloge interne, en pas de danse complets (gauche + droite) par seconde. */
const CLOCK_HZ = 1.6;

const INPUTS = PROPRIOCEPTION_SIZE + 5;
export const LEG_SIZES = [INPUTS, 32, MOTOR_COUNT] as const;

const CLOCK = PROPRIOCEPTION_SIZE;
const ORDER = PROPRIOCEPTION_SIZE + 2;
const DECISION_DT = DT * STEPS_PER_DECISION;

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** Cap d'une direction horizontale : 0 = vers +Z. */
export const headingFrom = (d: { x: number; z: number }) => Math.atan2(d.x, d.z);

/** Cap du torse : angle autour de la verticale, 0 = vers +Z. */
export function headingOf(biped: Biped): number {
  const q = biped.bodies[0]!.rotation();
  return Math.atan2(2 * (q.x * q.z + q.w * q.y), 1 - 2 * (q.x * q.x + q.y * q.y));
}

/**
 * Le cerveau des jambes. Une seule moitié est apprise : on l'interroge sur la situation et sur
 * son image dans un miroir, puis on combine. Gauche et droite partagent ainsi tout ce qu'elles
 * apprennent. Il ne sait rien de l'équilibre ni de la marche au départ.
 */
export class Walker {
  readonly network: Network;
  readonly command: Command = { heading: 0, speed: 0 };
  /** Dernière décision, dans [-1, 1]. */
  readonly action = new Float32Array(MOTOR_COUNT);
  private readonly biped: Biped;
  /** Dernière situation perçue. Les activations de `network` lui correspondent. */
  readonly input = new Float32Array(INPUTS);
  private readonly mirrored = new Float32Array(INPUTS);
  private readonly other = new Float32Array(MOTOR_COUNT);
  private readonly targets = new Float32Array(MOTOR_COUNT);
  private readonly ranges: readonly (readonly [number, number])[];
  private decisions = 0;

  /** `range` : la marche garde une amplitude modérée, le relevé va jusqu'aux butées. */
  constructor(biped: Biped, weights: Float32Array, range: 'walk' | 'full' = 'walk') {
    this.biped = biped;
    this.ranges = MOTORS.map((m) => (range === 'full' ? stopsOf(m) : [m.min, m.max]));
    this.network = new Network(LEG_SIZES, weights);
  }

  /** Remet l'horloge interne à zéro. */
  restart(): void {
    this.decisions = 0;
  }

  /** À appeler tous les `STEPS_PER_DECISION` pas. */
  decide(): void {
    const x = this.input;
    this.biped.proprioception(x);
    for (let i = MOTOR_COUNT; i < 2 * MOTOR_COUNT; i++) x[i]! *= 0.1;
    for (let i = 26; i < 29; i++) x[i]! *= 0.3;
    x[29]! *= 4;
    const phase = this.decisions * DECISION_DT * CLOCK_HZ * 2 * Math.PI;
    x[CLOCK] = Math.sin(phase);
    x[CLOCK + 1] = Math.cos(phase);
    const error = wrap(this.command.heading - headingOf(this.biped));
    x[ORDER] = Math.sin(error);
    x[ORDER + 1] = Math.cos(error);
    x[ORDER + 2] = this.command.speed / MAX_SPEED;
    this.decisions++;

    mirrorInput(this.mirrored, x);
    const { action } = this;
    this.other.set(this.network.forward(this.mirrored));
    const { other } = this;
    action.set(this.network.forward(x));
    for (let i = 0; i < MOTOR_COUNT; i++) {
      action[i] = 0.5 * (action[i]! + SIGN[i % 5]! * other[(i + 5) % MOTOR_COUNT]!);
      const [min, max] = this.ranges[i]!;
      const rest = STAND_POSE[i]!;
      const a = action[i]!;
      this.targets[i] = rest + (a > 0 ? a * (max - rest) : a * (rest - min));
    }
    this.biped.setTargets(this.targets);
  }
}

/** Dans un miroir gauche-droite, pivoter et écarter changent de signe. */
const SIGN = [1, -1, -1, 1, 1];

export function mirrorInput(out: Float32Array, x: Float32Array): void {
  for (let i = 0; i < MOTOR_COUNT; i++) {
    const from = (i + 5) % MOTOR_COUNT;
    out[i] = SIGN[i % 5]! * x[from]!;
    out[MOTOR_COUNT + i] = SIGN[i % 5]! * x[MOTOR_COUNT + from]!;
  }
  out[20] = -x[20]!;
  out[21] = x[21]!;
  out[22] = x[22]!;
  out[23] = -x[23]!;
  out[24] = x[24]!;
  out[25] = x[25]!;
  out[26] = x[26]!;
  out[27] = -x[27]!;
  out[28] = -x[28]!;
  out[29] = x[29]!;
  out[30] = x[31]!;
  out[31] = x[30]!;
  out[CLOCK] = -x[CLOCK]!;
  out[CLOCK + 1] = -x[CLOCK + 1]!;
  out[ORDER] = -x[ORDER]!;
  out[ORDER + 1] = x[ORDER + 1]!;
  out[ORDER + 2] = x[ORDER + 2]!;
}
