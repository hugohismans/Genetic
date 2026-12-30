import type { LegWeights } from '../../evolution/creature.ts';
import { hiderWins, Match } from '../../evolution/match.ts';
import type { PublishedDuel } from '../../evolution/published-duel.ts';
import { decodeWeights } from '../../evolution/published-run.ts';
import { PREPARATION, type Role } from '../../sim/hide-and-seek.ts';
import { HIDER_COLOR, SEEKER_COLOR } from './creature.ts';
import { strategyView } from './minds.ts';
import type { Show } from './show.ts';
import type { Stage } from './stage.ts';
import type { Story } from './Timeline.svelte';

/** Le temps de lire le résultat avant la partie suivante, en secondes simulées. */
const PAUSE = 4;
const css = (color: number) => `#${color.toString(16).padStart(6, '0')}`;
const percent = (x: number) => `${Math.round(x * 100)} %`;

/** Le cache-cache : une vraie partie, simulée en direct avec les cerveaux de l'époque choisie. */
export class HuntShow implements Show {
  readonly hint = 'Attrapez un joueur, une caisse ou la rampe : ils se débrouilleront à partir de là.';
  readonly story: Story;
  readonly minds = [
    { label: 'Cacheur', view: strategyView(() => this.mind('hider')) },
    { label: 'Chercheur', view: strategyView(() => this.mind('seeker')) },
  ];
  index = $state(0);
  headline = $state('');
  alert = $state(false);
  /** Deux joueurs par équipe au lieu d'un. */
  duo = $state(false);
  private readonly stage: Stage;
  private readonly duel: PublishedDuel;
  private readonly legs: LegWeights;
  private match: Match | undefined;
  private endedAt = 0;
  private seed: number;

  constructor(stage: Stage, duel: PublishedDuel, legs: LegWeights) {
    this.stage = stage;
    this.duel = duel;
    this.legs = legs;
    // Chaque visite commence dans une autre arène.
    this.seed = Math.floor(Math.random() * 1e9);
    const { epochs, realFrom } = duel;
    this.index = epochs.length - 1;
    const turning = epochs.findIndex((e) => e.generation >= realFrom);
    this.story = {
      generations: epochs.map((e) => e.generation),
      series: [
        { label: 'Cacheurs', color: css(HIDER_COLOR), values: epochs.map((e) => e.hider.score) },
        { label: 'Chercheurs', color: css(SEEKER_COLOR), values: epochs.map((e) => e.seeker.score) },
      ],
      marks: turning > 0 ? [turning] : [],
    };
  }

  pick(index: number): void {
    this.index = index;
    // Même arène d'une époque à l'autre : on compare les cerveaux, pas les murs.
    this.start();
  }

  restart(): void {
    this.seed++;
    this.start();
  }

  toggleDuo(): void {
    this.duo = !this.duo;
    this.start();
  }

  watch(): void {
    const { match } = this;
    if (!match) return;
    const { referee } = match;
    this.stage.showHunt(match);
    const seen = referee.spotted.filter(Boolean).length;
    this.alert = seen > 0 && !referee.over;
    if (!referee.over) {
      this.endedAt = match.time;
      if (referee.preparing) this.headline = `${this.duo ? 'Les chercheurs comptent' : 'Le chercheur compte'}… ${Math.ceil(PREPARATION - referee.time)}`;
      else {
        const state = this.duo ? (['Bien cachés', 'Un cacheur vu !', 'Tous vus !'][seen] ?? '') : seen ? 'Vu !' : 'Bien caché';
        this.headline = `${state} · ${this.duo ? 'invisibles' : 'invisible'} ${percent(referee.hiderScore())}`;
      }
      return;
    }
    const hidden = referee.hiderScore();
    if (referee.cheated) this.headline = 'Hors jeu ! On recommence.';
    else {
      const winner = hiderWins(hidden) ? 'cacheur' : 'chercheur';
      this.headline = `Invisible${this.duo ? 's' : ''} ${percent(hidden)} du temps : ${this.duo ? `les ${winner}s gagnent` : `le ${winner} gagne`} !`;
    }
    if (match.time - this.endedAt > PAUSE && !match.isHolding) this.restart();
  }

  tap(): void {}

  shove(): void {
    const { match } = this;
    if (!match) return;
    for (const biped of match.bipeds) {
      const angle = Math.random() * 2 * Math.PI;
      biped.shove(9 * Math.sin(angle), 9 * Math.cos(angle));
    }
  }

  private mind(role: Role) {
    return this.match?.players.find((p) => p.role === role)?.mind;
  }

  private start(): void {
    const { hider, seeker } = this.duel.epochs[this.index]!;
    const brains = { hider: decodeWeights(hider.weights), seeker: decodeWeights(seeker.weights) };
    this.match = new Match({ seed: this.seed, team: this.duo ? 2 : 1, ...(this.duel.odds[this.duo ? 1 : 0] ?? this.duel.odds[0]!) }, brains, this.legs);
    this.endedAt = 0;
    this.stage.showArena(this.match);
  }
}
