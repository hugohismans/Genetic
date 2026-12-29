import { quat, relativeRotation, toLocal, vec3, type Quat, type V3 } from './math.ts';
import { physics, type Collider, type ImpulseJoint, type RigidBody, type World } from './rapier.ts';
import {
  BODY_NAMES,
  FOOT_HALF,
  JOINTS,
  MOTORS,
  MOTOR_COUNT,
  PARTS,
  REST,
  TORSO_Y,
  stopsOf,
  type PartSpec,
} from './spec.ts';
import { CREATURE_GROUPS } from './vision.ts';

/**
 * Accès par axe aux moteurs et limites. En 0.21, les limites d'une rotule n'ont pas d'équivalent
 * public et `createImpulseJoint` ne rend pas la classe `SphericalImpulseJoint` annoncée : on
 * passe donc par la couche brute, ici et nulle part ailleurs. La version de Rapier est figée
 * dans package.json et `tests/biped.test.ts` vérifie le comportement.
 */
interface RawJoints {
  jointSetLimits(handle: number, axis: number, min: number, max: number): void;
  jointConfigureMotorModel(handle: number, axis: number, model: number): void;
  jointConfigureMotorPosition(
    handle: number,
    axis: number,
    target: number,
    stiffness: number,
    damping: number,
  ): void;
  jointSetMotorMaxForce(handle: number, axis: number, maxForce: number): void;
}
const rawOf = (joint: ImpulseJoint) => (joint as unknown as { rawSet: RawJoints }).rawSet;

const ANG_X = 3;
const FORCE_BASED = 1;

/** Angles et vitesses (2 × moteurs), verticale (3), vitesses du torse (6), hauteur, contacts (2). */
export const PROPRIOCEPTION_SIZE = 2 * MOTOR_COUNT + 12;

export interface Spawn {
  x: number;
  z: number;
  /** Cap initial en radians, 0 = regarde vers +Z. */
  yaw: number;
}

export class Biped {
  readonly bodies: RigidBody[] = [];
  readonly angles = new Float32Array(MOTOR_COUNT);
  readonly velocities = new Float32Array(MOTOR_COUNT);

  private readonly world: World;
  private readonly joints: ImpulseJoint[] = [];
  private readonly feet: Collider[] = [];
  private readonly rotations: Quat[] = BODY_NAMES.map(quat);
  private readonly spins: V3[] = BODY_NAMES.map(vec3);
  private readonly tmp = vec3();
  private readonly tmp2 = vec3();
  private limp = false;

  constructor(world: World, spawn: Spawn) {
    const R = physics();
    this.world = world;
    const sin = Math.sin(spawn.yaw);
    const cos = Math.cos(spawn.yaw);
    const rotation = { x: 0, y: Math.sin(spawn.yaw / 2), z: 0, w: Math.cos(spawn.yaw / 2) };

    for (const name of BODY_NAMES) {
      const [x, y, z] = REST[name];
      const body = world.createRigidBody(
        R.RigidBodyDesc.dynamic()
          .setTranslation(spawn.x + cos * x + sin * z, y + 0.005, spawn.z - sin * x + cos * z)
          .setRotation(rotation)
          .setCanSleep(false),
      );
      for (const part of PARTS[name]) {
        const collider = world.createCollider(colliderFor(part), body);
        if (name === 'footL' || name === 'footR') this.feet.push(collider);
      }
      this.bodies.push(body);
    }

    for (const spec of JOINTS) {
      const anchor = (name: typeof spec.parent) => {
        const origin = REST[name];
        return {
          x: spec.at[0] - origin[0],
          y: spec.at[1] - origin[1],
          z: spec.at[2] - origin[2],
        };
      };
      const a = anchor(spec.parent);
      const b = anchor(spec.child);
      const data =
        spec.kind === 'ball'
          ? R.JointData.spherical(a, b)
          : R.JointData.revolute(a, b, { x: 1, y: 0, z: 0 });
      const joint = world.createImpulseJoint(data, this.body(spec.parent), this.body(spec.child), true);
      joint.setContactsEnabled(false);
      this.joints.push(joint);
    }

    MOTORS.forEach((m) => {
      const joint = this.joints[m.joint]!;
      const raw = rawOf(joint);
      raw.jointSetLimits(joint.handle, ANG_X + m.axis, ...stopsOf(m));
      raw.jointConfigureMotorModel(joint.handle, ANG_X + m.axis, FORCE_BASED);
      raw.jointSetMotorMaxForce(joint.handle, ANG_X + m.axis, m.maxTorque);
    });
  }

  body(name: (typeof BODY_NAMES)[number]): RigidBody {
    return this.bodies[BODY_NAMES.indexOf(name)]!;
  }

  /** Angles visés, en radians, dans l'ordre de `MOTORS`. Ramenés dans les limites. */
  setTargets(targets: ArrayLike<number>): void {
    this.limp = false;
    for (let i = 0; i < MOTOR_COUNT; i++) {
      const m = MOTORS[i]!;
      const joint = this.joints[m.joint]!;
      const [min, max] = stopsOf(m);
      const target = Math.min(max, Math.max(min, targets[i]!));
      rawOf(joint).jointConfigureMotorPosition(
        joint.handle,
        ANG_X + m.axis,
        target,
        m.stiffness,
        m.damping,
      );
    }
  }

  /** Coupe les moteurs en gardant un léger frottement : poupée de chiffon. */
  goLimp(): void {
    if (this.limp) return;
    this.limp = true;
    for (const m of MOTORS) {
      const joint = this.joints[m.joint]!;
      rawOf(joint).jointConfigureMotorPosition(joint.handle, ANG_X + m.axis, 0, 0, 0.3);
    }
  }

  /** Lit l'état des articulations dans `angles` et `velocities`. */
  sense(): void {
    for (let i = 0; i < this.bodies.length; i++) {
      this.bodies[i]!.rotation(this.rotations[i]);
      this.bodies[i]!.angvel(this.spins[i]);
    }
    for (let i = 0; i < MOTOR_COUNT; ) {
      const jointIndex = MOTORS[i]!.joint;
      const spec = JOINTS[jointIndex]!;
      const p = BODY_NAMES.indexOf(spec.parent);
      const c = BODY_NAMES.indexOf(spec.child);
      const angle = relativeRotation(this.tmp, this.rotations[p]!, this.rotations[c]!);
      const wp = this.spins[p]!;
      const wc = this.spins[c]!;
      const speed = toLocal(this.tmp2, this.rotations[p]!, wc.x - wp.x, wc.y - wp.y, wc.z - wp.z);
      for (; i < MOTOR_COUNT && MOTORS[i]!.joint === jointIndex; i++) {
        const axis = MOTORS[i]!.axis;
        this.angles[i] = axis === 0 ? angle.x : axis === 1 ? angle.y : angle.z;
        this.velocities[i] = axis === 0 ? speed.x : axis === 1 ? speed.y : speed.z;
      }
    }
  }

  footTouching(side: 0 | 1): boolean {
    const foot = this.feet[side]!;
    let touching = false;
    this.world.contactPairsWith(foot, (other) => {
      if (touching || this.owns(other)) return;
      this.world.contactPair(foot, other, (manifold) => {
        if (manifold.numContacts() > 0) touching = true;
      });
    });
    return touching;
  }

  /** Tout ce que le corps sait de lui-même, dans le repère du torse. */
  proprioception(out: Float32Array): Float32Array {
    this.sense();
    out.set(this.angles, 0);
    out.set(this.velocities, MOTOR_COUNT);
    let o = 2 * MOTOR_COUNT;
    const torso = this.bodies[0]!;
    const q = this.rotations[0]!;
    const push = (v: V3) => {
      out[o++] = v.x;
      out[o++] = v.y;
      out[o++] = v.z;
    };
    push(toLocal(this.tmp, q, 0, 1, 0));
    const v = torso.linvel(this.tmp2);
    push(toLocal(this.tmp, q, v.x, v.y, v.z));
    const w = this.spins[0]!;
    push(toLocal(this.tmp, q, w.x, w.y, w.z));
    out[o++] = this.stature() - TORSO_Y;
    out[o++] = this.footTouching(0) ? 1 : 0;
    out[o++] = this.footTouching(1) ? 1 : 0;
    return out;
  }

  /** 1 = parfaitement droit, 0 = à l'horizontale, -1 = tête en bas. */
  uprightness(): number {
    const q = this.bodies[0]!.rotation();
    return 1 - 2 * (q.x * q.x + q.z * q.z);
  }

  mass(): number {
    return this.bodies.reduce((sum, body) => sum + body.mass(), 0);
  }

  torsoHeight(): number {
    return this.bodies[0]!.translation().y;
  }

  /** Hauteur du torse au-dessus du pied le plus bas : la même sur le plat et sur une rampe. */
  stature(): number {
    const left = this.body('footL').translation().y;
    const right = this.body('footR').translation().y;
    return this.torsoHeight() - Math.min(left, right) + FOOT_HALF[1];
  }

  /** Tombé : trop penché ou trop bas pour que les jambes portent encore. */
  hasFallen(): boolean {
    return this.uprightness() < 0.5 || this.stature() < TORSO_Y * 0.6;
  }

  /** Bien d'aplomb sur ses jambes. Plus exigeant que « pas tombé ». */
  isStanding(): boolean {
    return this.uprightness() > 0.85 && this.stature() > TORSO_Y * 0.8;
  }

  /** Tire la tête vers le haut (N·s). Sert d'aide temporaire à l'entraînement, jamais sur le site. */
  lift(impulse: number): void {
    const torso = this.bodies[0]!;
    const p = torso.translation();
    const q = torso.rotation();
    const reach = 0.36;
    const at = {
      x: p.x + 2 * (q.x * q.y - q.w * q.z) * reach,
      y: p.y + (1 - 2 * (q.x * q.x + q.z * q.z)) * reach,
      z: p.z + 2 * (q.y * q.z + q.w * q.x) * reach,
    };
    torso.applyImpulseAtPoint({ x: 0, y: impulse, z: 0 }, at, true);
  }

  /** Impulsion horizontale (N·s) sur le haut du torse. */
  shove(x: number, z: number): void {
    const p = this.bodies[0]!.translation();
    this.bodies[0]!.applyImpulseAtPoint({ x, y: 0, z }, { x: p.x, y: p.y + 0.2, z: p.z }, true);
  }

  has(body: RigidBody): boolean {
    return this.bodies.some((b) => b.handle === body.handle);
  }

  private owns(collider: Collider): boolean {
    const parent = collider.parent();
    return parent !== null && this.has(parent);
  }
}

function colliderFor(part: PartSpec) {
  const { ColliderDesc } = physics();
  const { shape } = part;
  const desc =
    shape.kind === 'capsule'
      ? ColliderDesc.capsule(shape.halfHeight, shape.radius)
      : shape.kind === 'ball'
        ? ColliderDesc.ball(shape.radius)
        : ColliderDesc.roundCuboid(
            shape.half[0] - shape.round,
            shape.half[1] - shape.round,
            shape.half[2] - shape.round,
            shape.round,
          );
  return desc.setTranslation(...part.offset).setMass(part.mass).setFriction(1).setRestitution(0).setCollisionGroups(CREATURE_GROUPS);
}
