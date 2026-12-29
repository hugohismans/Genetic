import { Goal } from '../../evolution/goal.ts';
import type { Command } from '../../evolution/walker.ts';
import type { Biped } from '../../sim/biped.ts';
import type { Rng } from '../../sim/rng.ts';

const REACH = 4;
const SPEED = 0.65;
/** Au bout de ce temps, un but choisi au hasard est abandonné : il est peut-être derrière un obstacle. */
const PATIENCE = 14;

/**
 * Le drapeau du plateau : posé au hasard, ou par le visiteur.
 * C'est la place que prendra le cerveau de la stratégie. Il ne touche à aucun muscle.
 */
export class Guide {
  readonly flag = new Goal(SPEED);
  private readonly rng: Rng;
  private chosenByHand = false;
  private giveUpAt = PATIENCE;

  constructor(rng: Rng) {
    this.rng = rng;
    this.wander();
  }

  place(x: number, z: number): void {
    this.flag.set(x, z);
    this.chosenByHand = true;
  }

  update(biped: Biped, command: Command, time: number): void {
    if (!this.chosenByHand && (this.flag.reached || time > this.giveUpAt)) {
      this.wander();
      this.giveUpAt = time + PATIENCE;
    }
    this.flag.update(biped, command);
  }

  private wander(): void {
    const angle = this.rng.range(0, 2 * Math.PI);
    const distance = REACH * Math.sqrt(this.rng.range(0.15, 1));
    this.flag.set(distance * Math.sin(angle), distance * Math.cos(angle));
  }
}
