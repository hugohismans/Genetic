import type { Box } from './arena.ts';
import type { V3 } from './math.ts';
import { physics, type RigidBody, type World } from './rapier.ts';
import { CRATE, RAMP, RAMP_LENGTH, type Tool, type ToolKind } from './tools.ts';

/** Portée du regard en mètres, et largeur habituelle du champ de vision en radians. */
export const FIELD = (90 * Math.PI) / 180;
export const RANGE = 8;

export interface Viewer {
  eye: V3;
  /** Direction du regard, de longueur 1. */
  gaze: V3;
  /** Largeur du champ de vision, en radians. */
  field: number;
}

/** Ce qui peut cacher la vue. Les créatures n'en font pas partie : elles sont transparentes. */
export interface Space {
  /** Distance libre depuis `from` dans cette direction (de longueur 1), au plus `max`. */
  clear(from: V3, direction: V3, max: number): number;
  /** La même distance, et ce que le rayon a touché. Le résultat est réutilisé à l'appel suivant. */
  look(from: V3, direction: V3, max: number): Glimpse;
}

export interface Glimpse {
  distance: number;
  /** Un outil, ou rien de particulier : un mur, ou le vide. */
  kind: ToolKind | null;
}

const toward: V3 = { x: 0, y: 0, z: 0 };

/** Voir : au moins un de ces points est dans le champ, à portée, sans obstacle entre les deux. */
export function canSee({ eye, gaze, field }: Viewer, points: readonly V3[], space: Space): boolean {
  for (const p of points) {
    const x = p.x - eye.x;
    const y = p.y - eye.y;
    const z = p.z - eye.z;
    const distance = Math.hypot(x, y, z);
    if (distance > RANGE) continue;
    if (distance < 1e-6) return true;
    toward.x = x / distance;
    toward.y = y / distance;
    toward.z = z / distance;
    if (toward.x * gaze.x + toward.y * gaze.y + toward.z * gaze.z < Math.cos(field / 2)) continue;
    if (space.clear(eye, toward, distance) >= distance - 1e-4) return true;
  }
  return false;
}

/** Groupes Rapier : les créatures ont le leur, que les rayons de vision ignorent. */
export const CREATURE_GROUPS = (0x0002 << 16) | 0xffff;
const SIGHT_GROUPS = ((0xffff << 16) | 0x0001) >>> 0;

/** Le vrai monde : murs, caisses, tout ce qui n'est pas une créature. */
export class PhysicsSpace implements Space {
  private readonly world: World;
  private readonly kinds: ReadonlyMap<number, ToolKind>;
  private readonly glimpse: Glimpse = { distance: 0, kind: null };

  /** `tools` : le corps physique de chaque outil, pour les reconnaître. */
  constructor(world: World, tools: readonly (readonly [Tool, RigidBody])[] = []) {
    this.world = world;
    this.kinds = new Map(tools.map(([tool, body]) => [body.handle, tool.kind]));
  }

  clear(from: V3, direction: V3, max: number): number {
    return this.look(from, direction, max).distance;
  }

  look(from: V3, direction: V3, max: number): Glimpse {
    const R = physics();
    const hit = this.world.castRay(new R.Ray(from, direction), max, true, undefined, SIGHT_GROUPS);
    const body = hit?.collider.parent();
    this.glimpse.distance = hit ? hit.timeOfImpact : max;
    this.glimpse.kind = (body && this.kinds.get(body.handle)) ?? null;
    return this.glimpse;
  }
}

/** Les mêmes murs et outils, sans moteur physique : pour le brouillon rapide de l'entraînement. */
export class BoxSpace implements Space {
  private readonly boxes: readonly Box[];
  private readonly tools: readonly Tool[];
  private readonly glimpse: Glimpse = { distance: 0, kind: null };

  constructor(boxes: readonly Box[], tools: readonly Tool[] = []) {
    this.boxes = boxes;
    this.tools = tools;
  }

  clear(from: V3, d: V3, max: number): number {
    return this.look(from, d, max).distance;
  }

  look(from: V3, d: V3, max: number): Glimpse {
    let nearest = max;
    let kind: ToolKind | null = null;
    // Une division par zéro donne l'infini, et le calcul reste juste.
    const ix = 1 / d.x;
    const iy = 1 / d.y;
    const iz = 1 / d.z;
    for (const b of this.boxes) {
      const x1 = (b.x - b.halfX - from.x) * ix;
      const x2 = (b.x + b.halfX - from.x) * ix;
      const z1 = (b.z - b.halfZ - from.z) * iz;
      const z2 = (b.z + b.halfZ - from.z) * iz;
      const y1 = -from.y * iy;
      const y2 = (b.height - from.y) * iy;
      const enter = Math.max(0, Math.min(x1, x2), Math.min(y1, y2), Math.min(z1, z2));
      const leave = Math.min(nearest, Math.max(x1, x2), Math.max(y1, y2), Math.max(z1, z2));
      if (enter <= leave) nearest = enter;
    }
    for (const tool of this.tools) {
      const crate = tool.kind === 'crate';
      const height = crate ? CRATE.height : RAMP.height;
      if (from.y >= height && d.y >= 0) continue;
      // À hauteur constante, une rampe se présente comme un pavé : sa partie plus haute que le rayon.
      const cut = crate ? 0 : Math.min(RAMP_LENGTH, Math.max(0, from.y) / Math.tan(RAMP.slope)) / 2;
      const { turn } = tool;
      const cx = tool.x + (turn === 1 ? cut : turn === 3 ? -cut : 0);
      const cz = tool.z + (turn === 0 ? cut : turn === 2 ? -cut : 0);
      const halfX = tool.halfX - (turn % 2 ? cut : 0);
      const halfZ = tool.halfZ - (turn % 2 ? 0 : cut);
      const x1 = (cx - halfX - from.x) * ix;
      const x2 = (cx + halfX - from.x) * ix;
      const z1 = (cz - halfZ - from.z) * iz;
      const z2 = (cz + halfZ - from.z) * iz;
      const y1 = -from.y * iy;
      const y2 = (height - from.y) * iy;
      const enter = Math.max(0, Math.min(x1, x2), Math.min(y1, y2), Math.min(z1, z2));
      const leave = Math.min(nearest, Math.max(x1, x2), Math.max(y1, y2), Math.max(z1, z2));
      if (enter > leave) continue;
      nearest = enter;
      kind = tool.kind;
    }
    this.glimpse.distance = nearest;
    this.glimpse.kind = kind;
    return this.glimpse;
  }
}
