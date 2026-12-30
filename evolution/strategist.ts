import type { V3 } from '../sim/math.ts';
import { REACH, toolInReach, type Tool, type ToolKind } from '../sim/tools.ts';
import { canSee, RANGE, type Space, type Viewer } from '../sim/vision.ts';
import { CHASE, PREPARATION, TOP_SPEED, type Role } from '../sim/hide-and-seek.ts';
import { Network } from './network.ts';
import { headingFrom, type Command } from './walker.ts';

/** Décisions par seconde. */
export const STRATEGY_HZ = 6;

const DEGREE = Math.PI / 180;
/** Les yeux, dans le champ de vision ; puis les « moustaches » : ce qui est tout près, tout autour. */
const EYES = [0, 15, -15, 30, -30, 44, -44].map((a) => a * DEGREE);
const WHISKERS = [90, -90, 135, -135, 180].map((a) => a * DEGREE);
const WHISKER_RANGE = 2;
export const RAYS = [
  ...EYES.map((angle) => ({ angle, range: RANGE })),
  ...WHISKERS.map((angle) => ({ angle, range: WHISKER_RANGE })),
];
/** Les rayons partent à hauteur de genou, pour rencontrer aussi les rampes. */
const RAY_HEIGHT = 0.2;

/** Ce que le cerveau perçoit, dans l'ordre de ses entrées. */
export const SENSES = [
  ['Obstacles', RAYS.length],
  ['Caisses', RAYS.length],
  ['Rampes', RAYS.length],
  ['Adversaire', 6],
  ['Allié', 4],
  ['Caisse proche', 4],
  ['Rampe proche', 6],
  ['Outil', 6],
  ['Corps', 4],
  ['Temps', 2],
] as const;
const starts = SENSES.map((_, i) => SENSES.slice(0, i).reduce((sum, [, n]) => sum + n, 0));
const [WALL, CRATE, RAMP, FOE, FRIEND, NEAR_CRATE, NEAR_RAMP, TOOL, SELF, TIME] = starts as [
  number, number, number, number, number, number, number, number, number, number,
];
const SENSED = TIME + 2;
/** Quatre neurones de mémoire vive, quatre qui oublient lentement. */
const KEEP = [0, 0, 0, 0, 0.8, 0.8, 0.8, 0.8];
export const MEMORY = KEEP.length;
/** Virage, allure et clé des verrous. */
const ORDERS = 3;
export const STRATEGY_SIZES = [SENSED + MEMORY, 32, ORDERS + MEMORY] as const;

/** Le cap se corrige au plus de `STEER` par décision, et ne s'éloigne jamais du corps de plus de `LEAD` : au-delà, les jambes s'emmêlent. */
const STEER = 30 * DEGREE;
const LEAD = 80 * DEGREE;
/** En deçà, la main hésite : elle ne touche pas au verrou. */
const HESITATION = 0.3;

/** Ce que le cerveau de la stratégie a besoin de savoir d'un corps. */
export interface Body extends Viewer {
  readonly visible: readonly V3[];
  readonly velocity: V3;
  readonly fallen: boolean;
  /** Hauteur du sol ou de la rampe sous ses pieds. */
  readonly ground: number;
}

/** Tout ce qui l'entoure. Le cerveau n'en perçoit que ce que ses sens laissent passer. */
export interface Surroundings {
  foes: readonly Body[];
  friends: readonly Body[];
  tools: readonly Tool[];
  space: Space;
  time: number;
}

/**
 * Le cerveau de la stratégie. Il ne connaît ni l'arène ni sa position : seulement ce qu'il voit,
 * ce qu'il frôle et ce dont il se souvient. Personne ne lui dit ce qu'est une cachette, ni à quoi
 * servent une caisse, une rampe ou un verrou.
 * Comme pour les jambes, il raisonne aussi dans un miroir : gauche et droite s'apprennent ensemble.
 */
export class Strategist {
  readonly network: Network;
  readonly input = new Float32Array(STRATEGY_SIZES[0]);
  /** Il voit au moins un adversaire. */
  sees = false;
  private readonly role: Role;
  private readonly mirrored = new Float32Array(STRATEGY_SIZES[0]);
  private readonly memory = new Float32Array(MEMORY);
  private readonly mirroredMemory = new Float32Array(MEMORY);
  private readonly orders = new Float32Array(ORDERS);
  private readonly mirroredOrders = new Float32Array(ORDERS);
  /** Cap tenu d'une décision à l'autre. Repartir du regard, qui se balance, ferait zigzaguer. */
  private course: number | undefined;
  private readonly from: V3 = { x: 0, y: 0, z: 0 };
  private readonly ray: V3 = { x: 0, y: 0, z: 0 };

  constructor(weights: Float32Array, role: Role) {
    this.role = role;
    this.network = new Network(STRATEGY_SIZES, weights);
  }

  /**
   * Donne un cap et une allure aux jambes. Rend le geste sur le verrou de l'outil à portée :
   * positif pour verrouiller, négatif pour libérer, 0 pour ne rien faire.
   */
  decide(command: Command, self: Body, around: Surroundings): number {
    this.sense(self, around);
    const { orders, mirroredOrders } = this;
    const { input, mirrored } = this;
    for (let i = 0; i < SENSED; i++) mirrored[i] = SIGN[i]! * input[MIRROR[i]!]!;
    this.think(mirrored, this.mirroredMemory, mirroredOrders);
    this.think(input, this.memory, orders);
    const heading = headingFrom(self.gaze);
    const lead = (this.course ?? heading) + 0.5 * (orders[0]! - mirroredOrders[0]!) * STEER - heading;
    this.course = heading + Math.max(-LEAD, Math.min(LEAD, Math.atan2(Math.sin(lead), Math.cos(lead))));
    command.heading = this.course;
    const pace = (0.5 * (orders[1]! + mirroredOrders[1]!) + 1) / 2;
    command.speed = pace < 0.2 ? 0 : pace * TOP_SPEED;
    const key = 0.5 * (orders[2]! + mirroredOrders[2]!);
    return Math.abs(key) < HESITATION || self.fallen ? 0 : key;
  }

  /** Immobile et aveugle : les chercheurs pendant la préparation. */
  wait(command: Command): void {
    this.sees = false;
    this.input.fill(0);
    command.speed = 0;
  }

  private think(input: Float32Array, memory: Float32Array, orders: Float32Array): void {
    input.set(memory, SENSED);
    const out = this.network.forward(input);
    for (let i = 0; i < MEMORY; i++) memory[i] = KEEP[i]! * memory[i]! + (1 - KEEP[i]!) * out[ORDERS + i]!;
    for (let i = 0; i < ORDERS; i++) orders[i] = out[i]!;
  }

  private sense(self: Body, { foes, friends, tools, space, time }: Surroundings): void {
    const x = this.input.fill(0);
    const { eye, gaze } = self;
    const heading = headingFrom(gaze);
    const sin = Math.sin(heading);
    const cos = Math.cos(heading);
    /** Direction d'un point, vue de soi : (gauche, devant), et sa distance. */
    const toward = (at: number, px: number, pz: number): number => {
      const dx = px - eye.x;
      const dz = pz - eye.z;
      const distance = Math.max(0.01, Math.hypot(dx, dz));
      x[at] = (dx * cos - dz * sin) / distance;
      x[at + 1] = (dx * sin + dz * cos) / distance;
      return distance;
    };

    Object.assign(this.from, { x: eye.x, y: self.ground + RAY_HEIGHT, z: eye.z });
    for (let i = 0; i < RAYS.length; i++) {
      const { angle, range } = RAYS[i]!;
      this.ray.x = Math.sin(heading + angle);
      this.ray.z = Math.cos(heading + angle);
      const { distance, kind } = space.look(this.from, this.ray, range);
      const closeness = 1 - distance / range;
      x[WALL + i] = closeness;
      if (kind === 'crate') x[CRATE + i] = closeness;
      if (kind === 'ramp') x[RAMP + i] = closeness;
    }

    const foe = nearestSeen(self, foes, space);
    this.sees = foe !== null;
    if (foe) {
      x[FOE] = 1;
      x[FOE + 3] = 1 - toward(FOE + 1, foe.eye.x, foe.eye.z) / RANGE;
      const facing = headingFrom(foe.gaze) - heading;
      x[FOE + 4] = Math.sin(facing);
      x[FOE + 5] = Math.cos(facing);
    }
    const friend = nearestSeen(self, friends, space);
    if (friend) {
      x[FRIEND] = 1;
      x[FRIEND + 3] = 1 - toward(FRIEND + 1, friend.eye.x, friend.eye.z) / RANGE;
    }
    for (const [at, kind] of [[NEAR_CRATE, 'crate'], [NEAR_RAMP, 'ramp']] as const) {
      const near = this.nearestTool(self, heading, tools, kind, space);
      if (!near) continue;
      x[at] = 1;
      x[at + 3] = 1 - toward(at + 1, near.x, near.z) / RANGE;
      if (kind === 'crate') continue;
      // Par quel côté elle se monte.
      const up = (near.turn * Math.PI) / 2 - heading;
      x[at + 4] = Math.sin(up);
      x[at + 5] = Math.cos(up);
    }
    const tool = toolInReach(tools, eye.x, eye.z);
    if (tool) {
      x[TOOL] = 1;
      toward(TOOL + 1, tool.x, tool.z);
      x[TOOL + 3] = tool.kind === 'crate' ? 1 : -1;
      x[TOOL + 4] = tool.owner === this.role ? 1 : 0;
      x[TOOL + 5] = tool.owner !== null && tool.owner !== this.role ? 1 : 0;
    }
    const v = self.velocity;
    x[SELF] = v.x * cos - v.z * sin;
    x[SELF + 1] = v.x * sin + v.z * cos;
    x[SELF + 2] = 2 * self.ground;
    x[SELF + 3] = self.fallen ? 1 : 0;
    x[TIME] = time < PREPARATION ? 1 : 0;
    x[TIME + 1] = time < PREPARATION ? 1 - time / PREPARATION : 1 - (time - PREPARATION) / CHASE;
  }

  /** L'outil de cette sorte le plus proche, parmi ceux qu'il voit ou qu'il touche presque. */
  private nearestTool({ eye, field }: Body, heading: number, tools: readonly Tool[], kind: ToolKind, space: Space): Tool | null {
    let best: Tool | null = null;
    let nearest = RANGE;
    for (const tool of tools) {
      if (tool.kind !== kind) continue;
      const dx = tool.x - eye.x;
      const dz = tool.z - eye.z;
      const distance = Math.hypot(dx, dz);
      if (distance >= nearest) continue;
      if (tool.distance(eye.x, eye.z) >= REACH) {
        const aside = Math.atan2(dx, dz) - heading;
        if (Math.abs(Math.atan2(Math.sin(aside), Math.cos(aside))) > field / 2) continue;
        this.ray.x = dx / distance;
        this.ray.z = dz / distance;
        if (space.look(this.from, this.ray, distance).kind !== kind) continue;
      }
      nearest = distance;
      best = tool;
    }
    return best;
  }
}

function nearestSeen(self: Body, others: readonly Body[], space: Space): Body | null {
  let best: Body | null = null;
  let nearest = Infinity;
  for (const other of others) {
    const distance = Math.hypot(other.eye.x - self.eye.x, other.eye.z - self.eye.z);
    if (distance >= nearest || !canSee(self, other.visible, space)) continue;
    nearest = distance;
    best = other;
  }
  return best;
}

/** Dans un miroir, chaque rayon devient son symétrique et ce qui est à gauche change de signe. */
const MIRROR = Uint8Array.from({ length: STRATEGY_SIZES[0] }, (_, i) => i);
const SIGN = new Float32Array(STRATEGY_SIZES[0]).fill(1);
RAYS.forEach(({ angle }, i) => {
  const found = RAYS.findIndex((r) => Math.abs(r.angle + angle) < 1e-9);
  for (const start of [WALL, CRATE, RAMP]) MIRROR[start + i] = start + (found < 0 ? i : found);
});
for (const i of [FOE + 1, FOE + 4, FRIEND + 1, NEAR_CRATE + 1, NEAR_RAMP + 1, NEAR_RAMP + 4, TOOL + 1, SELF]) SIGN[i] = -1;
