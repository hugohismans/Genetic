import type { Biped } from './biped.ts';
import { Hand, pick } from './grab.ts';
import type { V3 } from './math.ts';
import { physics, type RigidBody, type World } from './rapier.ts';

/** Un monde physique qu'on fait avancer pas à pas et où l'on peut tout attraper. */
export abstract class Scene {
  abstract readonly world: World;
  abstract readonly bipeds: readonly Biped[];
  abstract readonly crates: readonly RigidBody[];
  /** Peut-on attraper quelque chose à travers le décor ? */
  protected readonly reachThrough: boolean = false;
  protected hand: Hand | null = null;

  abstract step(): void;

  /** Saisit le corps mobile visé par le rayon. Rend le point saisi, ou null s'il n'y a rien. */
  grab(origin: V3, direction: V3): V3 | null {
    this.release();
    const found = pick(this.world, origin, direction, this.reachThrough);
    if (!found) return null;
    const owner = this.bipeds.find((b) => b.has(found.body));
    this.hand = new Hand(this.world, found, owner ? owner.mass() : found.body.mass(), this.world.timestep);
    return found.point;
  }

  /** Hauteur du sol fixe à cet endroit (butte comprise), ou null au-dessus du vide. */
  groundAt(x: number, z: number): number | null {
    const R = physics();
    const ray = new R.Ray({ x, y: 5, z }, { x: 0, y: -1, z: 0 });
    const hit = this.world.castRay(ray, 6, true, R.QueryFilterFlags.EXCLUDE_DYNAMIC);
    return hit ? 5 - hit.timeOfImpact : null;
  }

  get isHolding(): boolean {
    return this.hand !== null;
  }

  /** La créature tenue en l'air, s'il y en a une. */
  get heldCreature(): Biped | undefined {
    const { hand } = this;
    return hand ? this.bipeds.find((b) => b.has(hand.held)) : undefined;
  }

  /** Déplace la main ; le corps tenu suit au bout de son ressort. */
  drag(target: V3): void {
    if (this.hand) Object.assign(this.hand.target, target);
  }

  release(): void {
    this.hand?.release();
    this.hand = null;
  }

  /** Libère la mémoire WASM. Indispensable : le ramasse-miettes ne la voit pas. */
  dispose(): void {
    this.world.free();
  }
}
