/** Ce que le site lit du cache-cache : les deux champions de chaque époque retenue. */
export interface PublishedDuel {
  name: string;
  createdAt: string;
  sizes: number[];
  /** Première génération entraînée en vraie physique. */
  realFrom: number;
  /** Largeur du regard du chercheur, en radians, trouvée par l'entraînement pour équilibrer le jeu. */
  seekerField: number;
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
