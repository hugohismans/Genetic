import { ARENA_HALF } from './arena.ts';
import type { V3 } from './math.ts';
import { canSee, FIELD, type Space, type Viewer } from './vision.ts';

/** Les chercheurs comptent, immobiles et aveugles, pendant que les cacheurs se préparent. Puis ils cherchent. */
export const PREPARATION = 12;
export const CHASE = 24;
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
  /** Pour chaque cacheur : un chercheur le voit-il en ce moment ? */
  readonly spotted: boolean[] = [];
  /** Secondes passées à chercher, et part de ces secondes où les cacheurs étaient en vue. */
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
  update(hiders: readonly Player[], seekers: readonly Player[], dt: number): void {
    if (this.over) return;
    if (hiders.some((h) => outside(h.eye))) this.cheated = 'hider';
    else if (seekers.some((s) => outside(s.eye))) this.cheated = 'seeker';
    hiders.forEach((hider, i) => {
      this.spotted[i] = !this.preparing && seekers.some((s) => canSee(s, hider.visible, this.space));
    });
    if (!this.preparing) {
      this.chased += dt;
      this.seen += (dt * this.spotted.filter(Boolean).length) / hiders.length;
    }
    this.time += dt;
  }

  /** Part du temps de recherche passée hors de vue, en moyenne sur l'équipe. Sortir de l'arène fait tout perdre. */
  hiderScore(): number {
    if (this.cheated) return this.cheated === 'hider' ? 0 : 1;
    return this.chased > 0 ? 1 - this.seen / this.chased : 1;
  }
}

function outside(p: V3): boolean {
  return Math.abs(p.x) > ARENA_HALF + 0.1 || Math.abs(p.z) > ARENA_HALF + 0.1 || p.y < -0.5 || p.y > 3;
}
