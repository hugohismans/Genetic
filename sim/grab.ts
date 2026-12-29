import type { V3 } from './math.ts';
import { physics, type ImpulseJoint, type RigidBody, type World } from './rapier.ts';

export interface Pick {
  body: RigidBody;
  point: V3;
}

/**
 * Premier corps mobile sur le trajet du rayon. Un second essai plus large pardonne un doigt imprécis.
 * `through` : passe à travers le décor fixe, pour les murs que l'écran ne montre pas.
 */
export function pick(world: World, origin: V3, dir: V3, through = false): Pick | null {
  const R = physics();
  const maxDistance = 60;
  const at = (t: number): V3 => ({
    x: origin.x + dir.x * t,
    y: origin.y + dir.y * t,
    z: origin.z + dir.z * t,
  });
  const filter = through ? R.QueryFilterFlags.EXCLUDE_FIXED : undefined;
  const hit = world.castRay(new R.Ray(origin, dir), maxDistance, true, filter);
  const direct = hit?.collider.parent();
  if (hit && direct?.isDynamic()) return { body: direct, point: at(hit.timeOfImpact) };

  const limit = hit ? hit.timeOfImpact : maxDistance;
  const near = world.castShape(
    origin,
    { x: 0, y: 0, z: 0, w: 1 },
    dir,
    new R.Ball(0.12),
    0,
    limit,
    true,
    R.QueryFilterFlags.EXCLUDE_FIXED,
  );
  const body = near?.collider.parent();
  if (!near || !body?.isDynamic()) return null;
  return { body, point: { ...body.translation() } };
}

const HAND_SPEED = 7;
const LIN_AXES = [0, 1, 2] as const;

interface RawMotors {
  jointConfigureMotorModel(handle: number, axis: number, model: number): void;
  jointConfigureMotorPosition(h: number, axis: number, t: number, k: number, c: number): void;
  jointSetMotorMaxForce(handle: number, axis: number, maxForce: number): void;
}

/**
 * Une main invisible qui tient un point d'un corps au bout d'un ressort.
 * Sa force est plafonnée : elle soulève et promène, mais ne traverse ni n'écrase rien.
 */
export class Hand {
  readonly held: RigidBody;
  readonly target: V3;
  private readonly world: World;
  private readonly anchor: RigidBody;
  private readonly position: V3;
  private readonly maxMove: number;

  /** `carriedMass` : masse de tout ce qui vient avec le corps saisi (la créature entière). */
  constructor(world: World, { body, point }: Pick, carriedMass: number, dt: number) {
    const R = physics();
    this.world = world;
    this.held = body;
    this.position = { ...point };
    this.target = { ...point };
    this.maxMove = HAND_SPEED * dt;
    this.anchor = world.createRigidBody(
      R.RigidBodyDesc.kinematicPositionBased().setTranslation(point.x, point.y, point.z),
    );

    const p = body.translation();
    const q = body.rotation();
    const inverse = { x: -q.x, y: -q.y, z: -q.z, w: q.w };
    const local = rotate(inverse, { x: point.x - p.x, y: point.y - p.y, z: point.z - p.z });
    body.setAngularDamping(4);
    const free = 0 as unknown as Parameters<typeof R.JointData.generic>[3];
    const joint: ImpulseJoint = world.createImpulseJoint(
      R.JointData.generic({ x: 0, y: 0, z: 0 }, local, { x: 1, y: 0, z: 0 }, free),
      this.anchor,
      body,
      true,
    );
    const raw = (joint as unknown as { rawSet: RawMotors }).rawSet;
    for (const axis of LIN_AXES) {
      raw.jointConfigureMotorModel(joint.handle, axis, R.MotorModel.ForceBased);
      raw.jointConfigureMotorPosition(joint.handle, axis, 0, carriedMass * 250, carriedMass * 28);
      raw.jointSetMotorMaxForce(joint.handle, axis, carriedMass * 45);
    }
  }

  /** À appeler avant chaque pas de simulation. */
  update(): void {
    const { position: p, target: t } = this;
    const dx = t.x - p.x;
    const dy = t.y - p.y;
    const dz = t.z - p.z;
    const distance = Math.hypot(dx, dy, dz);
    const k = distance > this.maxMove ? this.maxMove / distance : 1;
    p.x += dx * k;
    p.y += dy * k;
    p.z += dz * k;
    this.anchor.setNextKinematicTranslation(p);
  }

  /** Retirer l'ancre retire aussi le ressort. */
  release(): void {
    this.held.setAngularDamping(0);
    this.world.removeRigidBody(this.anchor);
  }
}

function rotate(q: { x: number; y: number; z: number; w: number }, v: V3): V3 {
  const tx = 2 * (q.y * v.z - q.z * v.y);
  const ty = 2 * (q.z * v.x - q.x * v.z);
  const tz = 2 * (q.x * v.y - q.y * v.x);
  return {
    x: v.x + q.w * tx + (q.y * tz - q.z * ty),
    y: v.y + q.w * ty + (q.z * tx - q.x * tz),
    z: v.z + q.w * tz + (q.x * ty - q.y * tx),
  };
}
