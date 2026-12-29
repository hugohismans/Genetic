import { Legs } from '../../evolution/legs.ts';
import { PROGRAMS, type Lesson } from '../../evolution/lessons.ts';
import { decodeWeights, type PublishedRun } from '../../evolution/published-run.ts';
import { Simulation } from '../../sim/simulation.ts';
import { Guide } from './guide.ts';
import { legsView } from './minds.ts';
import { seconds, type Show } from './show.ts';
import type { Stage } from './stage.ts';
import type { Story } from './Timeline.svelte';

/** Temps laissé à une chute avant de relancer un essai, en secondes simulées. */
const REST = 2.5;
/** Au-delà, il ne se relèvera plus : on relance aussi. */
const RISE_LIMIT = 15;
const LESSONS: readonly Lesson[] = Object.values(PROGRAMS).flatMap((p) => p.lessons as readonly Lesson[]);

/** L'école de la marche : une créature seule, un drapeau à rejoindre. */
export class WalkShow implements Show {
  readonly hint = 'Touchez le sol pour déplacer le drapeau. Attrapez-le, ou une caisse, pour le promener.';
  readonly story: Story;
  readonly minds = [{ label: 'Jambes', view: legsView(() => this.legs?.active) }];
  index = $state(0);
  private upright = $state(0);
  private posture = $state<'up' | 'down' | 'held'>('up');
  private rising = $state(false);
  private readonly stage: Stage;
  private readonly run: PublishedRun;
  private readonly riseWeights: Float32Array;
  private sim: Simulation | undefined;
  private legs: Legs | undefined;
  private guide: Guide | undefined;
  private since = 0;
  private fellAt = 0;
  private attempt = 0;

  constructor(stage: Stage, run: PublishedRun, riseWeights: Float32Array) {
    this.stage = stage;
    this.run = run;
    this.riseWeights = riseWeights;
    const { champions } = run;
    this.index = champions.length - 1;
    this.story = {
      generations: champions.map((c) => c.generation),
      series: [{ label: 'Note', color: '#2f63f2', values: champions.map((c) => c.score) }],
      marks: champions.flatMap((c, i) => (i > 0 && c.lesson !== champions[i - 1]!.lesson ? [i] : [])),
      note: (i) => {
        const { lesson, success } = champions[i]!;
        const label = LESSONS.find((l) => l.id === lesson)?.label ?? '';
        return `Leçon : ${label.toLowerCase()}. Examen : ${Math.round(success * 100)} %`;
      },
    };
  }

  get alert(): boolean {
    return this.posture === 'down';
  }

  get headline(): string {
    if (this.posture === 'held') return 'Dans les airs';
    if (this.posture === 'up') return `Debout depuis ${seconds(this.upright)} s`;
    if (this.rising) return 'Se relève…';
    return this.upright > 0 ? `Par terre après ${seconds(this.upright)} s` : 'Par terre';
  }

  pick(index: number): void {
    this.index = index;
    this.restart();
  }

  restart(): void {
    const champion = this.run.champions[this.index]!;
    const weights = decodeWeights(champion.weights);
    // Se relever est appris en dernier : les époques plus anciennes restent à terre.
    const rise = champion.lesson === 'terrain' ? this.riseWeights : undefined;
    this.sim = new Simulation({
      seed: ++this.attempt,
      control: (biped, rng) => {
        const legs = (this.legs = new Legs(biped, weights, rise));
        const guide = (this.guide = new Guide(rng));
        return (_, time) => {
          guide.update(biped, legs.command, time);
          legs.decide();
        };
      },
    });
    this.stage.showPlayground(this.sim);
    this.upright = 0;
    this.since = 0;
    this.posture = 'up';
  }

  watch(): void {
    const { sim, guide, legs } = this;
    if (!sim || !guide) return;
    this.stage.showFlag(guide.flag.x, guide.flag.z);
    if (sim.biped.torsoHeight() < -6) return this.restart();
    const next = sim.heldCreature ? 'held' : sim.biped.hasFallen() ? 'down' : 'up';
    if (next === 'up') {
      if (this.posture !== 'up') this.since = sim.time;
      this.upright = sim.time - this.since;
    } else if (next === 'down') {
      if (this.posture !== 'down') this.fellAt = sim.time;
      if (this.posture === 'held') this.upright = 0;
      const limit = legs?.rising ? RISE_LIMIT : REST;
      if (sim.time - this.fellAt > limit && !sim.isHolding) return this.restart();
    }
    this.posture = next;
    this.rising = legs?.rising ?? false;
  }

  tap(x: number, z: number): void {
    this.guide?.place(x, z);
  }

  shove(): void {
    this.sim?.shove(9);
  }
}
