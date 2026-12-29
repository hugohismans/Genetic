import { Biped, type Spawn } from '../sim/biped.ts';
import { toWorld, vec3, type V3 } from '../sim/math.ts';
import type { World } from '../sim/rapier.ts';
import { HEAD, TORSO_Y } from '../sim/spec.ts';
import { FIELD } from '../sim/vision.ts';
import { Legs } from './legs.ts';
import type { Body } from './strategist.ts';
import type { Command } from './walker.ts';

export interface LegWeights {
  walk: Float32Array;
  rise: Float32Array;
}

/** Un joueur en chair et en os : le corps physique, porté par les jambes figées. */
export class Creature implements Body {
  readonly biped: Biped;
  readonly legs: Legs;
  readonly eye = vec3();
  readonly gaze = vec3();
  /** On l'aperçoit par la tête, le torse ou un genou. */
  readonly visible: V3[] = [this.eye, vec3(), vec3(), vec3()];
  velocity = vec3();
  /** Hauteur de ce qu'il a sous les pieds. */
  ground = 0;
  readonly field: number;

  constructor(world: World, spawn: Spawn, weights: LegWeights, field = FIELD) {
    this.field = field;
    this.biped = new Biped(world, spawn);
    this.legs = new Legs(this.biped, weights.walk, weights.rise);
    this.legs.command.heading = spawn.yaw;
    this.observe();
  }

  get command(): Command {
    return this.legs.command;
  }

  get fallen(): boolean {
    return this.legs.rising;
  }

  /** Relit la position du corps, après un pas de physique. */
  observe(): void {
    const torso = this.biped.bodies[0]!;
    const p = torso.translation();
    const q = torso.rotation();
    toWorld(this.eye, q, ...HEAD.offset);
    this.eye.x += p.x;
    this.eye.y += p.y;
    this.eye.z += p.z;
    this.ground = Math.max(0, p.y - TORSO_Y);
    toWorld(this.gaze, q, 0, 0, 1);
    Object.assign(this.visible[1]!, p);
    Object.assign(this.visible[2]!, this.biped.body('shinL').translation());
    Object.assign(this.visible[3]!, this.biped.body('shinR').translation());
    this.velocity = torso.linvel();
  }
}
