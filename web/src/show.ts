import type { MindView } from './minds.ts';
import type { Story } from './Timeline.svelte';

/** Un spectacle : une suite de scènes simulées en direct, et ce que l'interface en dit. */
export interface Show {
  readonly story: Story;
  readonly hint: string;
  /** La phrase du moment, et si elle est à montrer en rouge. */
  readonly headline: string;
  readonly alert: boolean;
  readonly index: number;
  readonly minds: readonly { label: string; view: MindView }[];
  /** Passe à une autre époque et relance. */
  pick(index: number): void;
  /** Prépare une nouvelle scène, que l'on confie à l'écran. */
  restart(): void;
  /** À chaque image. */
  watch(): void;
  /** Un appui bref sur le sol. */
  tap(x: number, z: number): void;
  shove(): void;
  /** Pour les spectacles qui se jouent aussi à deux contre deux. */
  readonly duo?: boolean;
  toggleDuo?(): void;
}

export const seconds = (t: number) =>
  t.toLocaleString('fr-FR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
