import type { Role } from './hide-and-seek.ts';
import { hillPoints } from './ramp.ts';
import { physics, type RigidBody, type World } from './rapier.ts';

export type ToolKind = 'crate' | 'ramp';

/** Aussi haute qu'un mur, et plus large qu'une porte : une caisse peut la boucher. */
export const CRATE = { half: 0.55, height: 1.25 } as const;
/** Assez douce pour ces jambes-là, assez haute pour regarder par-dessus un mur. */
export const RAMP = { slope: (17 * Math.PI) / 180, height: 0.45, width: 1, top: 0.6 } as const;
export const RAMP_LENGTH = RAMP.height / Math.tan(RAMP.slope) + RAMP.top;

/** On manie un outil dont le bord est à moins de cette distance de son torse. */
export const REACH = 0.6;

const MASS = 5;
const SKID = 0.012;

/** Quart de tour du sens de montée : 0 = +Z, 1 = +X, 2 = -Z, 3 = -X. */
export type Turn = 0 | 1 | 2 | 3;

export interface ToolSpec {
  kind: ToolKind;
  x: number;
  z: number;
  turn: Turn;
}

/**
 * Une caisse ou une rampe. Elle glisse au sol sans jamais tourner : une caisse poussée dans une
 * porte la bouche vraiment, et le brouillon de l'entraînement la décrit exactement.
 */
export class Tool implements ToolSpec {
  readonly kind: ToolKind;
  readonly turn: Turn;
  readonly halfX: number;
  readonly halfZ: number;
  x: number;
  z: number;
  /** L'équipe qui l'a verrouillée : elle seule peut la libérer. */
  owner: Role | null = null;

  constructor({ kind, x, z, turn }: ToolSpec) {
    this.kind = kind;
    this.turn = turn;
    this.x = x;
    this.z = z;
    const across = kind === 'crate' ? CRATE.half : RAMP.width / 2;
    const along = kind === 'crate' ? CRATE.half : RAMP_LENGTH / 2;
    this.halfX = turn % 2 ? along : across;
    this.halfZ = turn % 2 ? across : along;
  }

  /** Hauteur du dessus à cet endroit, supposé dans l'emprise au sol. */
  heightAt(x: number, z: number): number {
    if (this.kind === 'crate') return CRATE.height;
    const { turn } = this;
    const along = turn === 0 ? z - this.z : turn === 1 ? x - this.x : turn === 2 ? this.z - z : this.x - x;
    return Math.max(0, Math.min(RAMP.height, (along + RAMP_LENGTH / 2) * Math.tan(RAMP.slope)));
  }

  /** Distance au sol jusqu'à son bord, 0 si l'on est dessus. */
  distance(x: number, z: number): number {
    return Math.hypot(Math.max(0, Math.abs(x - this.x) - this.halfX), Math.max(0, Math.abs(z - this.z) - this.halfZ));
  }
}

/** L'outil à portée de main, s'il y en a un : le plus proche. */
export function toolInReach(tools: readonly Tool[], x: number, z: number): Tool | null {
  let best: Tool | null = null;
  let nearest = REACH;
  for (const tool of tools) {
    const d = tool.distance(x, z);
    if (d >= nearest) continue;
    nearest = d;
    best = tool;
  }
  return best;
}

/** Verrouille (`wish` positif) ou libère (négatif). Personne ne défait le verrou de l'autre équipe. */
export function turnKey(tool: Tool, team: Role, wish: number): void {
  if (wish > 0 && tool.owner === null) tool.owner = team;
  else if (wish < 0 && tool.owner === team) tool.owner = null;
}

/** L'outil dans le monde physique, posé sur deux patins qui glissent bien. */
export function createTool(world: World, tool: Tool): RigidBody {
  const R = physics();
  const crate = tool.kind === 'crate';
  const body = world.createRigidBody(
    R.RigidBodyDesc.dynamic().setTranslation(tool.x, SKID, tool.z).lockRotations(),
  );
  const { half, height } = CRATE;
  const yaw = (tool.turn * Math.PI) / 2;
  const turned = { x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) };
  const shape = crate
    ? R.ColliderDesc.roundCuboid(half - 0.02, height / 2 - 0.02, half - 0.02, 0.02).setTranslation(0, height / 2, 0)
    : R.ColliderDesc.convexHull(rampPoints())!.setRotation(turned);
  world.createCollider(shape.setMass(MASS).setFriction(crate ? 0.4 : 1), body);
  const long = (crate ? half : RAMP_LENGTH / 2) - 0.1;
  for (const side of [-0.35, 0.35]) {
    const [x, z] = tool.turn % 2 ? [0, side] : [side, 0];
    world.createCollider(
      R.ColliderDesc.cuboid(tool.turn % 2 ? long : 0.05, 0.02, tool.turn % 2 ? 0.05 : long)
        .setTranslation(x, 0.02 - SKID, z)
        .setMass(0.01)
        .setFriction(0.3)
        .setFrictionCombineRule(R.CoefficientCombineRule.Min),
      body,
    );
  }
  return body;
}

/** Sommets de la rampe, centrée sur son emprise. */
export function rampPoints(): Float32Array {
  const points = hillPoints({ ...RAMP, x: 0, z: 0, yaw: 0, descent: false });
  return Float32Array.from(points, (v, i) => (i % 3 === 2 ? v - RAMP_LENGTH / 2 : v));
}
