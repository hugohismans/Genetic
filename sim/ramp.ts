import type { Collider, World } from './rapier.ts';
import { physics } from './rapier.ts';

export interface HillSpec {
  /** Début de la montée, puis cap de la pente. */
  x: number;
  z: number;
  yaw: number;
  /** Pente en radians. */
  slope: number;
  height: number;
  width: number;
  /** Longueur du plat au sommet. */
  top: number;
  /** Redescend-on en pente (vrai) ou au bord d'un à-pic (faux) ? */
  descent: boolean;
}

/** Sommets de la butte, par paires gauche-droite le long du profil, dans son propre repère. */
export function hillPoints({ slope, height, width, top, descent }: HillSpec): number[] {
  const run = height / Math.tan(slope);
  const profile = [
    [0, 0],
    [run, height],
    [run + top, height],
    [run + top + (descent ? run : 0), 0],
  ] as const;
  return profile.flatMap(([z, y]) => [-width / 2, y, z, width / 2, y, z]);
}

/** Une butte fixe : montée, plat, puis descente. */
export function createHill(world: World, spec: HillSpec): Collider {
  const R = physics();
  const desc = R.ColliderDesc.convexHull(new Float32Array(hillPoints(spec)));
  if (!desc) throw new Error('Butte dégénérée');
  return world.createCollider(
    desc
      .setTranslation(spec.x, 0, spec.z)
      .setRotation({ x: 0, y: Math.sin(spec.yaw / 2), z: 0, w: Math.cos(spec.yaw / 2) })
      .setFriction(1),
  );
}
