import { headingOf, type Command } from '../../evolution/walker.ts';
import type { Biped } from '../../sim/biped.ts';
import type { Rng } from '../../sim/rng.ts';

const REACH = 4;
const ARRIVED = 0.45;
const SPEED = 0.65;

/**
 * Traduit un drapeau posé sur le plateau en ordre pour les jambes : un cap et une vitesse.
 * C'est la place que prendra le cerveau de la stratégie. Il ne touche à aucun muscle.
 */
export class Guide {
  readonly flag = { x: 0, z: 0 };
  private readonly rng: Rng;
  private chosenByHand = false;

  constructor(rng: Rng) {
    this.rng = rng;
    this.wander();
  }

  place(x: number, z: number): void {
    this.flag.x = x;
    this.flag.z = z;
    this.chosenByHand = true;
  }

  update(biped: Biped, command: Command): void {
    const p = biped.bodies[0]!.translation();
    let dx = this.flag.x - p.x;
    let dz = this.flag.z - p.z;
    if (Math.hypot(dx, dz) < ARRIVED) {
      if (this.chosenByHand) {
        command.speed = 0;
        command.heading = headingOf(biped);
        return;
      }
      this.wander();
      dx = this.flag.x - p.x;
      dz = this.flag.z - p.z;
    }
    command.heading = Math.atan2(dx, dz);
    command.speed = SPEED;
  }

  private wander(): void {
    const angle = this.rng.range(0, 2 * Math.PI);
    const distance = REACH * Math.sqrt(this.rng.range(0.15, 1));
    this.flag.x = distance * Math.sin(angle);
    this.flag.z = distance * Math.cos(angle);
  }
}
