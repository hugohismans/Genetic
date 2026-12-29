import { STRATEGY_SIZES, type Strategist } from '../../evolution/strategist.ts';
import { LEG_SIZES, type Walker } from '../../evolution/walker.ts';

/** De quoi dessiner n'importe quel petit cerveau : le nom de ses entrées et de ses sorties, et ses valeurs. */
export interface MindView {
  sizes: readonly number[];
  /** Groupes d'entrées, dans l'ordre. */
  senses: readonly (readonly [string, number])[];
  /** Groupes de sorties, chacun avec ses noms. */
  outputs: readonly (readonly string[])[];
  read(): { values: readonly ArrayLike<number>[]; weights: Float32Array } | undefined;
}

const MUSCLES = ['Hanche', 'Pivot', 'Écart', 'Genou', 'Cheville'];

export const legsView = (source: () => Walker | undefined): MindView => ({
  sizes: LEG_SIZES,
  senses: [
    ['Angles', 10],
    ['Vitesses', 10],
    ['Équilibre', 10],
    ['Pieds', 2],
    ['Horloge', 2],
    ['Ordre', 3],
  ],
  outputs: ['G', 'D'].map((side) => MUSCLES.map((m) => `${m} ${side}`)),
  read() {
    const walker = source();
    return walker && {
      values: [walker.input, ...walker.network.layers.slice(0, -1), walker.action],
      weights: walker.network.weights,
    };
  },
});

export const strategyView = (source: () => Strategist | undefined): MindView => ({
  sizes: STRATEGY_SIZES,
  senses: [
    ['Yeux', 7],
    ['Frôle', 5],
    ['Adversaire', 6],
    ['Vitesse', 2],
    ['Temps', 2],
    ['Chute', 1],
    ['Mémoire', 8],
  ],
  outputs: [['Virage'], ['Allure'], ['', '', '', 'Mémoire', '', '', '', '']],
  read() {
    const mind = source();
    return mind && { values: [mind.input, ...mind.network.layers], weights: mind.network.weights };
  },
});
