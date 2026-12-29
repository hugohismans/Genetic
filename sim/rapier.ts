/**
 * Point d'entrée unique vers Rapier. Le reste de `sim/` passe toujours par `physics()`,
 * ce qui permet au banc de mesure de comparer les variantes du paquet sans toucher au code.
 */
import type RapierModule from '@dimforge/rapier3d-simd-compat';

export type Rapier = typeof RapierModule;
export type World = RapierModule.World;
export type RigidBody = RapierModule.RigidBody;
export type Collider = RapierModule.Collider;
export type ImpulseJoint = RapierModule.ImpulseJoint;

let loaded: Rapier | undefined;

export async function initPhysics(
  load: () => Promise<{ default: Rapier }> = () => import('@dimforge/rapier3d-simd-compat'),
): Promise<Rapier> {
  if (!loaded) {
    const module = (await load()).default;
    await module.init();
    loaded = module;
  }
  return loaded;
}

export function physics(): Rapier {
  if (!loaded) throw new Error('Appeler `await initPhysics()` avant de créer une simulation.');
  return loaded;
}
