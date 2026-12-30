import { ARENA_HALF } from './arena.ts';
import type { V3 } from './math.ts';
import { canSee, type Space, type Viewer } from './vision.ts';

/** Les chercheurs comptent, immobiles et aveugles, pendant que les cacheurs se préparent. Puis ils cherchent. */
export const PREPARATION = 12;
export const CHASE = 36;
export const MATCH = PREPARATION + CHASE;

export type Role = 'hider' | 'seeker';

/** Allure la plus vive, en m/s. La même pour tous : fuir ne suffit pas, il faut ruser. */
export const TOP_SPEED = 0.9;

/** Les règles qui changent avec l'équilibre du jeu. Elles sont les mêmes pour toutes les parties du site. */
export interface Odds {
  /** Largeur du regard des chercheurs, en radians. */
  seekerField: number;
  /** Part des arènes où la cabane a une porte de plus, sans caisse pour la boucher. */
  spareDoor: number;
}

/** Du plus facile pour les cacheurs (0) au plus facile pour les chercheurs (`max`). */
export const HANDICAP = { start: 1, max: 2 } as const;

/**
 * Un seul réglage équilibre le jeu, cherché pendant l'entraînement. Il élargit d'abord le regard des
 * chercheurs, de 60° à 180°. Si cela ne suffit pas, il ouvre une seconde porte de plus en plus souvent.
 */
export function oddsAt(handicap: number): Odds {
  return {
    seekerField: (Math.PI / 3) * (1 + 2 * Math.min(1, handicap)),
    spareDoor: 0.8 * Math.max(0, handicap - 1),
  };
}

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
