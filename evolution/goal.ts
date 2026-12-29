import type { Biped } from '../sim/biped.ts';
import { headingOf, type Command } from './walker.ts';

const ARRIVED = 0.45;
/** Une fois arrivé, on ne repart que si l'on s'est vraiment éloigné. Sinon, on tourne autour du but. */
const LEFT = 1.1;

/** Un point à rejoindre, traduit en ordres pour les jambes : un cap, une vitesse, puis « stop ». */
export class Goal {
  x = 0;
  z = 0;
  reached = false;
  private readonly speed: number;

  constructor(speed: number) {
    this.speed = speed;
  }

  set(x: number, z: number): void {
    this.x = x;
    this.z = z;
    this.reached = false;
  }

  distance(biped: Biped): number {
    const p = biped.bodies[0]!.translation();
    return Math.hypot(this.x - p.x, this.z - p.z);
  }

  update(biped: Biped, command: Command): void {
    const distance = this.distance(biped);
    if (this.reached && distance > LEFT) this.reached = false;
    if (!this.reached && distance < ARRIVED) {
      this.reached = true;
      command.heading = headingOf(biped);
    }
    if (this.reached) {
      command.speed = 0;
      return;
    }
    const p = biped.bodies[0]!.translation();
    command.heading = Math.atan2(this.x - p.x, this.z - p.z);
    command.speed = this.speed;
  }
}
