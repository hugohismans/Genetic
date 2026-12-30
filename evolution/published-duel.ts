import type { Odds } from '../sim/hide-and-seek.ts';

/** Ce que le site lit du cache-cache : les deux champions de chaque époque retenue. */
export interface PublishedDuel {
  name: string;
  createdAt: string;
  sizes: number[];
  /** Première génération entraînée en vraie physique. */
  realFrom: number;
  /** Les règles trouvées par l'entraînement pour équilibrer le jeu, à un contre un puis à deux contre deux. */
  odds: Odds[];
  /** Joueurs par équipe, au plus. */
  team: number;
  epochs: DuelEpoch[];
}

export interface DuelEpoch {
  generation: number;
  hider: DuelChampion;
  seeker: DuelChampion;
}

export interface DuelChampion {
  /** Part du temps gagnée contre un même panel d'adversaires de toutes les époques, en vraie physique. */
  score: number;
  /** Float32 en base64. */
  weights: string;
}
