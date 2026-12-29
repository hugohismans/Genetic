import { ARENA_HALF } from './arena.ts';
import type { V3 } from './math.ts';
import { canSee, FIELD, type Space, type Viewer } from './vision.ts';

/** Le chercheur compte, immobile et aveugle, pendant que le cacheur se cache. Puis il cherche. */
export const PREPARATION = 8;
export const CHASE = 22;
export const MATCH = PREPARATION + CHASE;

export type Role = 'hider' | 'seeker';

/** Allure la plus vive, en m/s. Le chercheur est un peu plus lent : un cacheur repéré peut s'échapper. */
export const TOP_SPEED: Record<Role, number> = { hider: 0.9, seeker: 0.7 };

/**
 * Le chercheur voit plus ou moins large : c'est le réglage qui équilibre le jeu. Il est cherché
 * pendant l'entraînement, puis reste le même pour toutes les parties.
 */
export const SEEKER_FIELD = { min: Math.PI / 3, start: FIELD, max: Math.PI } as const;

/** Ce que les règles savent d'un joueur, quel que soit son corps. */
export interface Player extends Viewer {
  /** Les points de son corps qu'on peut apercevoir. */
  readonly visible: readonly V3[];
}

/** L'arbitre : la phase, qui voit qui, et les points. */
export class Referee {
  time = 0;
  /** Le chercheur voit le cacheur en ce moment. */
  spotted = false;
  /** Secondes passées à chercher, et secondes où le cacheur était en vue. */
  chased = 0;
  seen = 0;
  /** Quelqu'un a quitté l'arène : c'est un bug physique, pas une cachette. */
  cheated: Role | null = null;
  private readonly space: Space;

  constructor(space: Space) {
    this.space = space;
  }

  get preparing(): boolean {
    return this.time < PREPARATION;
  }

  get over(): boolean {
    return this.time >= MATCH || this.cheated !== null;
  }

  /** À appeler à intervalles réguliers de `dt` secondes. */
  update(hider: Player, seeker: Player, dt: number): void {
    if (this.over) return;
    if (outside(hider.eye)) this.cheated = 'hider';
    else if (outside(seeker.eye)) this.cheated = 'seeker';
    this.spotted = !this.preparing && canSee(seeker, hider.visible, this.space);
    if (!this.preparing) {
      this.chased += dt;
      if (this.spotted) this.seen += dt;
    }
    this.time += dt;
  }

  /** Part du temps de recherche passée hors de vue, de 0 à 1. Sortir de l'arène fait tout perdre. */
  hiderScore(): number {
    if (this.cheated) return this.cheated === 'hider' ? 0 : 1;
    return this.chased > 0 ? 1 - this.seen / this.chased : 1;
  }
}

function outside(p: V3): boolean {
  return Math.abs(p.x) > ARENA_HALF + 0.1 || Math.abs(p.z) > ARENA_HALF + 0.1 || p.y < -0.5 || p.y > 3;
}
