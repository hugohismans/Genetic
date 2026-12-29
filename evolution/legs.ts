import type { Biped } from '../sim/biped.ts';
import { DT, STEPS_PER_DECISION } from '../sim/simulation.ts';
import { Walker, type Command } from './walker.ts';

/** Durée d'aplomb exigée avant de rendre la main à la marche. */
const SETTLED = 0.4 / (DT * STEPS_PER_DECISION);

/**
 * Les jambes complètes : un réseau pour marcher, un autre pour se relever. Tous deux sont appris.
 * La seule règle écrite à la main est l'aiguillage : à terre, c'est le second qui commande.
 */
export class Legs {
  readonly command: Command;
  private readonly biped: Biped;
  private readonly walker: Walker;
  private readonly riser: Walker | undefined;
  private down = false;
  private steady = 0;

  constructor(biped: Biped, walkWeights: Float32Array, riseWeights?: Float32Array) {
    this.biped = biped;
    this.walker = new Walker(biped, walkWeights);
    this.riser = riseWeights && new Walker(biped, riseWeights, 'full');
    this.command = this.walker.command;
  }

  /** Le réseau aux commandes en ce moment. */
  get active(): Walker {
    return this.down && this.riser ? this.riser : this.walker;
  }

  get rising(): boolean {
    return this.down && this.riser !== undefined;
  }

  decide(): void {
    if (this.riser) {
      if (!this.down && this.biped.hasFallen()) {
        this.down = true;
        this.steady = 0;
        this.riser.restart();
      } else if (this.down) {
        this.steady = this.biped.isStanding() ? this.steady + 1 : 0;
        if (this.steady >= SETTLED) {
          this.down = false;
          this.walker.restart();
        }
      }
    }
    this.active.decide();
  }
}
