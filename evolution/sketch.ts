import type { Box, Place } from '../sim/arena.ts';
import type { V3 } from '../sim/math.ts';
import type { Rng } from '../sim/rng.ts';
import { FIELD } from '../sim/vision.ts';
import type { Body } from './strategist.ts';
import type { Command } from './walker.ts';

/**
 * Le brouillon : un pion à la place du corps, pour défricher la stratégie des centaines de fois
 * plus vite. Ses chiffres sont mesurés sur les vraies jambes. Rien d'appris ici n'est montré
 * sans être passé ensuite par la vraie physique.
 */
const RADIUS = 0.25;
/** Virage : le corps met du temps à lancer sa rotation, puis à l'arrêter. */
const TURN_RATE = 1.7;
const TURN_GAIN = 4.5;
const TURN_LAG = 0.17;
const TOP_SPEED = 0.85;
const RESPONSE = 0.5;
/** Chutes par seconde de marche, et temps pour se relever. */
const TRIPS = 0.025;
const DOWN = 3.4;
/** Balancement du regard en marchant : amplitude et cadence. */
const SWAY = 0.2;
const SWAY_RATE = 1.6 * 2 * Math.PI;

export class Pawn implements Body {
  readonly command: Command;
  readonly eye: V3;
  readonly gaze: V3 = { x: 0, y: 0, z: 1 };
  readonly velocity: V3 = { x: 0, y: 0, z: 0 };
  readonly visible: readonly V3[];
  readonly field: number;
  private readonly rng: Rng;
  private heading: number;
  private spin = 0;
  private down = 0;
  private readonly drift: number;
  private sway: number;

  constructor({ x, z, yaw }: Place, rng: Rng, field = FIELD) {
    this.rng = rng;
    this.field = field;
    this.eye = { x, y: 1.1, z };
    this.visible = [this.eye];
    this.heading = yaw;
    this.drift = rng.range(-0.15, 0.15);
    this.sway = rng.range(0, 2 * Math.PI);
    this.command = { heading: yaw, speed: 0 };
    this.look();
  }

  get fallen(): boolean {
    return this.down > 0;
  }

  step(dt: number, walls: readonly Box[], other: Pawn): void {
    this.down = Math.max(0, this.down - dt);
    const speed = this.fallen ? 0 : Math.min(TOP_SPEED, this.command.speed);
    if (speed > 0 && this.rng.next() < TRIPS * dt) this.down = DOWN;
    const error = this.command.heading + this.drift - this.heading;
    const wanted = this.fallen ? 0 : TURN_GAIN * Math.atan2(Math.sin(error), Math.cos(error));
    this.spin += (Math.max(-TURN_RATE, Math.min(TURN_RATE, wanted)) - this.spin) * (1 - Math.exp(-dt / TURN_LAG));
    this.heading += this.spin * dt;
    if (speed > 0) this.sway += SWAY_RATE * dt;
    const keep = Math.exp(-dt / RESPONSE);
    this.velocity.x = keep * this.velocity.x + (1 - keep) * speed * Math.sin(this.heading);
    this.velocity.z = keep * this.velocity.z + (1 - keep) * speed * Math.cos(this.heading);
    this.look();
    const p = this.eye;
    p.x += this.velocity.x * dt;
    p.z += this.velocity.z * dt;
    this.push(p.x - other.eye.x, p.z - other.eye.z, 2 * RADIUS);
    for (const w of walls) {
      const nearX = Math.max(w.x - w.halfX, Math.min(w.x + w.halfX, p.x));
      const nearZ = Math.max(w.z - w.halfZ, Math.min(w.z + w.halfZ, p.z));
      this.push(p.x - nearX, p.z - nearZ, RADIUS);
    }
  }

  private push(dx: number, dz: number, reach: number): void {
    const distance = Math.hypot(dx, dz);
    if (distance >= reach || distance < 1e-6) return;
    this.eye.x += (dx / distance) * (reach - distance);
    this.eye.z += (dz / distance) * (reach - distance);
  }

  private look(): void {
    const toward = this.heading + SWAY * Math.sin(this.sway);
    this.gaze.x = Math.sin(toward);
    this.gaze.z = Math.cos(toward);
  }
}
