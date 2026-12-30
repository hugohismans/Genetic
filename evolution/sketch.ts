import type { Box, Place } from '../sim/arena.ts';
import type { V3 } from '../sim/math.ts';
import type { Rng } from '../sim/rng.ts';
import { RAMP, type Tool } from '../sim/tools.ts';
import { FIELD } from '../sim/vision.ts';
import type { Body } from './strategist.ts';
import type { Command } from './walker.ts';

/**
 * Le brouillon : un pion à la place du corps, pour défricher la stratégie des centaines de fois
 * plus vite. Ses chiffres sont mesurés sur les vraies jambes. Rien d'appris ici n'est montré
 * sans être passé ensuite par la vraie physique.
 */
const RADIUS = 0.25;
const EYE = 1.1;
/** Hauteur des yeux d'un corps à terre. */
const LYING = 0.3;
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
/** Marche qu'on franchit sans y penser. Tomber de plus de `DROP` étale à tous les coups. */
const STEP = 0.06;
const DROP = 0.2;
/** Dans le haut d'une pente, qui ne monte pas franchement bascule : chutes par seconde. */
const TOPPLE = 2;
/** Et qui tourne vite, en radians par seconde, y trébuche parfois. */
const TWIST = { spin: 0.7, falls: 0.5 };
/** On monte lentement, en m/s, quelle que soit l'allure voulue ; et plus lentement encore en tournant. */
const UPHILL = 0.38;
const DRAG = 0.65;
const ROLL = 1;
const STEEP = { from: 0.15, to: RAMP.height - 0.03, climb: 0.2 };
const SWAY_RATE = 1.6 * 2 * Math.PI;

export class Pawn implements Body {
  readonly command: Command;
  readonly eye: V3;
  readonly gaze: V3 = { x: 0, y: 0, z: 1 };
  readonly velocity: V3 = { x: 0, y: 0, z: 0 };
  readonly visible: readonly V3[];
  readonly field: number;
  ground = 0;
  private limit = Infinity;
  private readonly rng: Rng;
  private heading: number;
  private spin = 0;
  private down = 0;
  private readonly drift: number;
  private sway: number;

  constructor({ x, z, yaw }: Place, rng: Rng, field = FIELD) {
    this.rng = rng;
    this.field = field;
    this.eye = { x, y: EYE, z };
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

  step(dt: number, walls: readonly Box[], tools: readonly Tool[], pawns: readonly Pawn[]): void {
    this.down = Math.max(0, this.down - dt);
    const speed = this.fallen ? 0 : Math.min(TOP_SPEED, this.command.speed);
    if (speed > 0 && this.rng.next() < TRIPS * dt) this.down = DOWN;
    const error = this.command.heading + this.drift - this.heading;
    const wanted = this.fallen ? 0 : TURN_GAIN * Math.atan2(Math.sin(error), Math.cos(error));
    this.spin += (Math.max(-TURN_RATE, Math.min(TURN_RATE, wanted)) - this.spin) * (1 - Math.exp(-dt / TURN_LAG));
    this.heading += this.spin * dt;
    if (speed > 0) this.sway += SWAY_RATE * dt;
    const keep = Math.exp(-dt / RESPONSE);
    const pace = Math.min(speed, this.limit);
    this.velocity.x = keep * this.velocity.x + (1 - keep) * pace * Math.sin(this.heading);
    this.velocity.z = keep * this.velocity.z + (1 - keep) * pace * Math.cos(this.heading);
    this.look();
    const p = this.eye;
    p.x += this.velocity.x * dt;
    p.z += this.velocity.z * dt;
    for (const other of pawns) if (other !== this) this.push(p.x - other.eye.x, p.z - other.eye.z, 2 * RADIUS);
    for (const tool of tools) this.shoulder(tool, walls, tools, pawns);
    for (const w of walls) {
      const nearX = Math.max(w.x - w.halfX, Math.min(w.x + w.halfX, p.x));
      const nearZ = Math.max(w.z - w.halfZ, Math.min(w.z + w.halfZ, p.z));
      this.push(p.x - nearX, p.z - nearZ, RADIUS);
    }
    let ground = 0;
    this.limit = Infinity;
    for (const tool of tools) {
      if (tool.distance(p.x, p.z) > 0) continue;
      ground = Math.max(ground, tool.heightAt(p.x, p.z));
      if (tool.kind !== 'ramp' || ground > STEEP.to) continue;
      const up = (tool.turn * Math.PI) / 2;
      if (this.fallen) {
        // Un corps à terre roule jusqu'en bas de la pente.
        p.x -= ROLL * dt * Math.sin(up);
        p.z -= ROLL * dt * Math.cos(up);
        continue;
      }
      const climb = Math.cos(this.heading - up);
      if (climb > 0.5) this.limit = UPHILL * Math.max(0.3, 1 - DRAG * Math.abs(this.spin));
      if (ground < STEEP.from) continue;
      const risk = speed * climb < STEEP.climb ? TOPPLE : Math.abs(this.spin) > TWIST.spin ? TWIST.falls : 0;
      if (risk > 0 && this.rng.next() < risk * dt) this.down = DOWN;
    }
    if (ground < this.ground - DROP) this.down = DOWN;
    this.ground = Math.min(ground, this.ground + STEP);
    p.y = (this.fallen ? LYING : EYE) + this.ground;
  }

  /** Bute-t-il sur cet outil, ou peut-il monter dessus ? Rend de combien il s'y enfonce. */
  private bump(tool: Tool): { x: number; z: number } | null {
    const { x, z } = this.eye;
    const nearX = Math.max(tool.x - tool.halfX, Math.min(tool.x + tool.halfX, x));
    const nearZ = Math.max(tool.z - tool.halfZ, Math.min(tool.z + tool.halfZ, z));
    const dx = nearX - x;
    const dz = nearZ - z;
    const distance = Math.hypot(dx, dz);
    if (distance >= RADIUS || tool.heightAt(nearX, nearZ) <= this.ground + STEP) return null;
    if (distance > 1e-6) return { x: (dx / distance) * (RADIUS - distance), z: (dz / distance) * (RADIUS - distance) };
    // Le centre est dedans : on ressort par le côté le plus proche.
    const outX = tool.halfX + RADIUS - Math.abs(x - tool.x);
    const outZ = tool.halfZ + RADIUS - Math.abs(z - tool.z);
    return outX < outZ ? { x: Math.sign(tool.x - x) * outX, z: 0 } : { x: 0, z: Math.sign(tool.z - z) * outZ };
  }

  /** Pousse l'outil devant soi. S'il est verrouillé ou coincé, c'est le pion qui recule. */
  private shoulder(tool: Tool, walls: readonly Box[], tools: readonly Tool[], pawns: readonly Pawn[]): void {
    const depth = this.bump(tool);
    if (!depth) return;
    if (tool.owner === null) {
      for (const axis of ['x', 'z'] as const) {
        const before = tool[axis];
        tool[axis] += depth[axis];
        const stuck =
          walls.some((w) => overlap(w, tool)) ||
          tools.some((t) => t !== tool && overlap(t, tool)) ||
          pawns.some((p) => p !== this && p.bump(tool));
        if (stuck) tool[axis] = before;
      }
    }
    const left = this.bump(tool);
    if (!left) return;
    this.eye.x -= left.x;
    this.eye.z -= left.z;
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

const overlap = (a: Pick<Box, 'x' | 'z' | 'halfX' | 'halfZ'>, b: Tool) =>
  Math.abs(a.x - b.x) < a.halfX + b.halfX && Math.abs(a.z - b.z) < a.halfZ + b.halfZ;
