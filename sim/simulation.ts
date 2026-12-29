import { Biped, type Spawn } from './biped.ts';
import { createReflex, type Controller, type Reflex } from './controllers.ts';
import { Hand, pick } from './grab.ts';
import type { V3 } from './math.ts';
import { createHill, type HillSpec } from './ramp.ts';
import { physics, type RigidBody, type World } from './rapier.ts';
import { Rng } from './rng.ts';

/** Pas de temps fixe, identique à l'entraînement et dans le navigateur. */
export const STEP_HZ = 60;
export const DT = 1 / STEP_HZ;
/** Le cerveau des jambes décide un pas sur deux (30 fois par seconde). */
export const STEPS_PER_DECISION = 2;
/** Le sol est un disque : au-delà du bord, on tombe. */
export const GROUND_RADIUS = 6;

/** `endless` : sol sans bord, pour juger la marche sans qu'elle s'arrête au vide. */
export function createWorld(endless = false): World {
  const R = physics();
  const world = new R.World({ x: 0, y: -9.81, z: 0 });
  world.timestep = DT;
  // Avec la valeur par défaut (1), les pieds glissent de ~3 cm/s sous charge malgré le frottement.
  // L'évolution apprendrait à patiner. À 4, il reste ~2 mm/s.
  world.integrationParameters.numInternalPgsIterations = 4;
  world.createCollider(
    (endless ? R.ColliderDesc.cuboid(100, 0.25, 100) : R.ColliderDesc.cylinder(0.25, GROUND_RADIUS))
      .setTranslation(0, -0.25, 0)
      .setFriction(1),
  );
  return world;
}

export const CRATE_HALF = 0.28;
const CRATE_MASS = 6;
const CRATES: readonly Spawn[] = [
  { x: 1.5, z: 0.7, yaw: 0.4 },
  { x: -1.6, z: -0.6, yaw: -0.3 },
];

export function createCrate(world: World, { x, z, yaw }: Spawn, mass = CRATE_MASS): RigidBody {
  const R = physics();
  const body = world.createRigidBody(
    R.RigidBodyDesc.dynamic()
      .setTranslation(x, CRATE_HALF, z)
      .setRotation({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) }),
  );
  const half = CRATE_HALF - 0.02;
  world.createCollider(
    R.ColliderDesc.roundCuboid(half, half, half, 0.02).setMass(mass).setFriction(0.6),
    body,
  );
  return body;
}

export interface SimulationOptions {
  seed: number;
  /** Un réflexe sans cerveau, ou n'importe quelle commande construite autour du corps. */
  control: Reflex | ((biped: Biped, rng: Rng) => Controller);
  spawn?: Spawn;
}

/** La butte du plateau, au fond : on monte par un côté, on redescend par l'autre. */
export const PLAYGROUND_HILL: HillSpec = {
  x: -2.6,
  z: -3.3,
  yaw: Math.PI / 2,
  slope: 0.26,
  height: 0.5,
  width: 1.9,
  top: 1.2,
  descent: true,
};

/** Un bipède seul sur son plateau, avec deux caisses et une butte. */
export class Simulation {
  readonly world: World;
  readonly biped: Biped;
  readonly crates: RigidBody[];
  readonly rng: Rng;
  steps = 0;
  private readonly control: Controller;
  private hand: Hand | null = null;

  constructor(options: SimulationOptions) {
    this.rng = new Rng(options.seed);
    this.world = createWorld();
    this.biped = new Biped(this.world, options.spawn ?? { x: 0, z: 0, yaw: 0 });
    createHill(this.world, PLAYGROUND_HILL);
    this.crates = CRATES.map((spawn) => createCrate(this.world, spawn));
    const { control } = options;
    this.control =
      typeof control === 'string' ? createReflex(control, this.rng) : control(this.biped, this.rng);
  }

  get time(): number {
    return this.steps * DT;
  }

  step(): void {
    if (this.steps % STEPS_PER_DECISION === 0) this.control(this.biped, this.time);
    this.hand?.update();
    this.world.step();
    this.steps++;
  }

  /** Saisit le corps mobile visé par le rayon. Rend le point saisi, ou null s'il n'y a rien. */
  grab(origin: V3, direction: V3): V3 | null {
    this.release();
    const found = pick(this.world, origin, direction);
    if (!found) return null;
    const mass = this.biped.has(found.body) ? this.biped.mass() : found.body.mass();
    this.hand = new Hand(this.world, found, mass, DT);
    return found.point;
  }

  /** Hauteur du sol fixe à cet endroit (butte comprise), ou null au-dessus du vide. */
  groundAt(x: number, z: number): number | null {
    const R = physics();
    const ray = new R.Ray({ x, y: 5, z }, { x: 0, y: -1, z: 0 });
    const hit = this.world.castRay(ray, 6, true, R.QueryFilterFlags.EXCLUDE_DYNAMIC);
    return hit ? 5 - hit.timeOfImpact : null;
  }

  get isHolding(): boolean {
    return this.hand !== null;
  }

  get holdsCreature(): boolean {
    return this.hand !== null && this.biped.has(this.hand.held);
  }

  /** Déplace la main ; le corps tenu suit au bout de son ressort. */
  drag(target: V3): void {
    if (this.hand) Object.assign(this.hand.target, target);
  }

  release(): void {
    this.hand?.release();
    this.hand = null;
  }

  /** Bourrade dans une direction tirée de la graine. */
  shove(strength: number): void {
    const angle = this.rng.range(0, Math.PI * 2);
    this.biped.shove(Math.sin(angle) * strength, Math.cos(angle) * strength);
  }

  /** Empreinte exacte (au bit près) des positions, rotations et vitesses. */
  fingerprint(): string {
    let hash = 0x811c9dc5;
    const view = new DataView(new ArrayBuffer(4));
    const mix = (value: number) => {
      view.setFloat32(0, value);
      for (let i = 0; i < 4; i++) hash = Math.imul(hash ^ view.getUint8(i), 0x01000193);
    };
    for (const body of [...this.biped.bodies, ...this.crates]) {
      const p = body.translation();
      const q = body.rotation();
      const v = body.linvel();
      const w = body.angvel();
      [p.x, p.y, p.z, q.x, q.y, q.z, q.w, v.x, v.y, v.z, w.x, w.y, w.z].forEach(mix);
    }
    return (hash >>> 0).toString(16).padStart(8, '0');
  }

  /** Libère la mémoire WASM. Indispensable : le ramasse-miettes ne la voit pas. */
  dispose(): void {
    this.world.free();
  }
}
