import type { Box } from './arena.ts';
import type { V3 } from './math.ts';
import { physics, type World } from './rapier.ts';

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

  constructor(world: World) {
    this.world = world;
  }

  clear(from: V3, direction: V3, max: number): number {
    const R = physics();
    const hit = this.world.castRay(new R.Ray(from, direction), max, true, undefined, SIGHT_GROUPS);
    return hit ? hit.timeOfImpact : max;
  }
}

/** Les mêmes murs, sans moteur physique : pour le brouillon rapide de l'entraînement. */
export class BoxSpace implements Space {
  private readonly boxes: readonly Box[];

  constructor(boxes: readonly Box[]) {
    this.boxes = boxes;
  }

  clear(from: V3, d: V3, max: number): number {
    let nearest = max;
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
    return nearest;
  }
}
