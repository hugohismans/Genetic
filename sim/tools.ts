import type { Role } from './hide-and-seek.ts';
import { hillPoints } from './ramp.ts';
import { physics, type RigidBody, type World } from './rapier.ts';

export type ToolKind = 'crate' | 'ramp';

/** Longue et plate, aussi haute qu'un mur : poussée par son grand côté, une caisse bouche une porte. */
export const CRATE = { long: 0.75, thick: 0.25, height: 1.25 } as const;
/** Assez douce pour ces jambes-là, assez haute pour regarder par-dessus un mur. */
export const RAMP = { slope: (17 * Math.PI) / 180, height: 0.45, width: 1, top: 0.6 } as const;
export const RAMP_LENGTH = RAMP.height / Math.tan(RAMP.slope) + RAMP.top;

/** On manie un outil dont le bord est à moins de cette distance de son torse. */
export const REACH = 0.6;
/** Secondes à tenir le verrou, sur un outil immobile, avant qu'il se ferme. On peut donc pousser d'abord. */
export const LOCK_TIME = 1;
/** En deçà, entre deux tours de jeu, l'outil est tenu pour immobile. */
const STILL = 0.02;

const MASS = 5;
const SKID = 0.012;

/** Quart de tour du sens de montée : 0 = +Z, 1 = +X, 2 = -Z, 3 = -X. Le grand côté d'une caisse lui fait face. */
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
  private steady = false;
  private wasX = Infinity;
  private wasZ = Infinity;
  private holder: Role | null = null;
  private gripped = false;
  private grip = 0;

  constructor({ kind, x, z, turn }: ToolSpec) {
    this.kind = kind;
    this.turn = turn;
    this.x = x;
    this.z = z;
    const across = kind === 'crate' ? CRATE.long : RAMP.width / 2;
    const along = kind === 'crate' ? CRATE.thick : RAMP_LENGTH / 2;
    this.halfX = turn % 2 ? along : across;
    this.halfZ = turn % 2 ? across : along;
  }

  /** À appeler au début de chaque tour de jeu : a-t-il bougé, et le tient-on toujours ? */
  watch(): void {
    this.steady = Math.hypot(this.x - this.wasX, this.z - this.wasZ) < STILL;
    this.wasX = this.x;
    this.wasZ = this.z;
    if (!this.gripped) this.grip = 0;
    this.gripped = false;
  }

  /**
   * Le geste d'un joueur sur le verrou pendant `dt` secondes : `wish` positif pour fermer, ce qui
   * prend du temps, négatif pour libérer. Personne ne défait le verrou de l'autre équipe.
   */
  turnKey(team: Role, wish: number, dt: number): void {
    if (wish < 0) {
      if (this.owner === team) this.owner = null;
      return;
    }
    if (this.owner !== null) return;
    this.grip = this.steady && this.holder === team ? this.grip + dt : 0;
    this.holder = team;
    this.gripped = true;
    if (this.grip > LOCK_TIME - dt / 2) this.owner = team;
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

/** L'outil dans le monde physique, posé sur deux patins qui glissent bien. */
export function createTool(world: World, tool: Tool): RigidBody {
  const R = physics();
  const crate = tool.kind === 'crate';
  const body = world.createRigidBody(
    R.RigidBodyDesc.dynamic().setTranslation(tool.x, SKID, tool.z).lockRotations(),
  );
  const { long, thick, height } = CRATE;
  const yaw = (tool.turn * Math.PI) / 2;
  const turned = { x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) };
  const shape = crate
    ? R.ColliderDesc.roundCuboid(long - 0.02, height / 2 - 0.02, thick - 0.02, 0.02)
        .setTranslation(0, height / 2, 0)
        .setRotation(turned)
    : R.ColliderDesc.convexHull(rampPoints())!.setRotation(turned);
  world.createCollider(shape.setMass(MASS).setFriction(crate ? 0.4 : 1), body);
  const skate = (crate ? thick : RAMP_LENGTH / 2) - 0.05;
  const apart = crate ? 0.55 : 0.35;
  for (const side of [-apart, apart]) {
    const [x, z] = tool.turn % 2 ? [0, side] : [side, 0];
    world.createCollider(
      R.ColliderDesc.cuboid(tool.turn % 2 ? skate : 0.05, 0.02, tool.turn % 2 ? 0.05 : skate)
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
