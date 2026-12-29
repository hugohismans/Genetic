/**
 * Le corps du bipède, en données pures : la physique et le rendu lisent cette même description.
 *
 * Repère : Y vers le haut, la créature regarde vers +Z, sa gauche est vers +X.
 * Unités : mètres, kilogrammes, radians, N·m.
 */
export type Vec3 = readonly [number, number, number];

export type ShapeSpec =
  | { kind: 'capsule'; halfHeight: number; radius: number }
  | { kind: 'ball'; radius: number }
  | { kind: 'box'; half: Vec3; round: number };

export interface PartSpec {
  shape: ShapeSpec;
  mass: number;
  /** Position de la forme dans le repère du corps qui la porte. */
  offset: Vec3;
}

export const BODY_NAMES = [
  'torso',
  'thighL',
  'shinL',
  'footL',
  'thighR',
  'shinR',
  'footR',
] as const;
export type BodyName = (typeof BODY_NAMES)[number];

const HIP_X = 0.12;
const THIGH = 0.26;
const SHIN = 0.24;
const ANKLE_H = 0.08;
export const FOOT_HALF: Vec3 = [0.085, 0.04, 0.16];

export const ANKLE_Y = ANKLE_H;
export const HIP_Y = ANKLE_H + SHIN + THIGH;
export const TORSO_Y = HIP_Y + 0.2;

const thigh: PartSpec = {
  shape: { kind: 'capsule', halfHeight: 0.07, radius: 0.075 },
  mass: 1.6,
  offset: [0, 0, 0],
};
const shin: PartSpec = {
  shape: { kind: 'capsule', halfHeight: 0.065, radius: 0.06 },
  mass: 1.1,
  offset: [0, 0, 0],
};
const foot: PartSpec = {
  shape: { kind: 'box', half: FOOT_HALF, round: 0.02 },
  mass: 0.9,
  offset: [0, 0, 0],
};

/** La tête est soudée au torse : même corps rigide, deux formes. */
export const PARTS: Record<BodyName, PartSpec[]> = {
  torso: [
    {
      shape: { kind: 'capsule', halfHeight: 0.07, radius: 0.19 },
      mass: 7,
      offset: [0, 0.02, 0],
    },
    { shape: { kind: 'ball', radius: 0.2 }, mass: 1.5, offset: [0, 0.36, 0.02] },
  ],
  thighL: [thigh],
  shinL: [shin],
  footL: [foot],
  thighR: [thigh],
  shinR: [shin],
  footR: [foot],
};

export const HEAD = PARTS.torso[1]!;

const kneeY = ANKLE_H + SHIN;
const footCenter = (x: number): Vec3 => [x, FOOT_HALF[1], 0.045];

/** Position de chaque corps, debout, l'origine étant au sol entre les pieds. */
export const REST: Record<BodyName, Vec3> = {
  torso: [0, TORSO_Y, 0],
  thighL: [HIP_X, HIP_Y - THIGH / 2, 0],
  shinL: [HIP_X, kneeY - SHIN / 2, 0],
  footL: footCenter(HIP_X),
  thighR: [-HIP_X, HIP_Y - THIGH / 2, 0],
  shinR: [-HIP_X, kneeY - SHIN / 2, 0],
  footR: footCenter(-HIP_X),
};

export interface MotorSpec {
  name: string;
  joint: number;
  /** 0 = X (balancer avant/arrière), 1 = Y (pivoter), 2 = Z (écarter). */
  axis: 0 | 1 | 2;
  /** Amplitude utilisée pour marcher. */
  min: number;
  max: number;
  /** Butées du corps, plus larges : elles permettent de s'accroupir à fond. */
  stops?: readonly [number, number];
  maxTorque: number;
  stiffness: number;
  damping: number;
}

export interface JointSpec {
  name: string;
  kind: 'ball' | 'hinge';
  parent: BodyName;
  child: BodyName;
  /** Point d'attache debout, dans le repère de la créature. */
  at: Vec3;
}

export const JOINTS: readonly JointSpec[] = [
  { name: 'hipL', kind: 'ball', parent: 'torso', child: 'thighL', at: [HIP_X, HIP_Y, 0] },
  { name: 'kneeL', kind: 'hinge', parent: 'thighL', child: 'shinL', at: [HIP_X, kneeY, 0] },
  { name: 'ankleL', kind: 'hinge', parent: 'shinL', child: 'footL', at: [HIP_X, ANKLE_H, 0] },
  { name: 'hipR', kind: 'ball', parent: 'torso', child: 'thighR', at: [-HIP_X, HIP_Y, 0] },
  { name: 'kneeR', kind: 'hinge', parent: 'thighR', child: 'shinR', at: [-HIP_X, kneeY, 0] },
  { name: 'ankleR', kind: 'hinge', parent: 'shinR', child: 'footR', at: [-HIP_X, ANKLE_H, 0] },
];

/** Autour de +X, un angle positif envoie la jambe vers l'arrière : lever la cuisse est négatif. */
const legMotors = (side: 'L' | 'R', firstJoint: number): MotorSpec[] => {
  const outward: [number, number] = side === 'L' ? [-0.25, 0.7] : [-0.7, 0.25];
  const hip = { joint: firstJoint, maxTorque: 70, stiffness: 270, damping: 13 };
  return [
    { ...hip, name: `hipPitch${side}`, axis: 0, min: -1.5, max: 0.7, stops: [-2.4, 0.7] },
    { ...hip, name: `hipYaw${side}`, axis: 1, min: -0.5, max: 0.5, maxTorque: 35 },
    { ...hip, name: `hipRoll${side}`, axis: 2, min: outward[0], max: outward[1] },
    {
      name: `knee${side}`,
      joint: firstJoint + 1,
      axis: 0,
      min: 0,
      max: 2,
      stops: [0, 2.6],
      maxTorque: 60,
      stiffness: 240,
      damping: 10,
    },
    {
      name: `ankle${side}`,
      joint: firstJoint + 2,
      axis: 0,
      min: -0.7,
      max: 0.7,
      stops: [-1, 0.9],
      maxTorque: 35,
      stiffness: 200,
      damping: 8,
    },
  ];
};

export const MOTORS: readonly MotorSpec[] = [...legMotors('L', 0), ...legMotors('R', 3)];
export const stopsOf = (m: MotorSpec): readonly [number, number] => m.stops ?? [m.min, m.max];
export const MOTOR_COUNT = MOTORS.length;

/** Posture debout, genoux à peine fléchis, dans l'ordre de `MOTORS`. */
export const STAND_POSE: readonly number[] = [
  -0.12, 0, 0.03, 0.24, -0.1, -0.12, 0, -0.03, 0.24, -0.1,
];
