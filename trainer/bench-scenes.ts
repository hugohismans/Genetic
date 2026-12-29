/** Scènes de mesure : des décors représentatifs de chaque étape, sans règles de jeu. */
import { Biped, PROPRIOCEPTION_SIZE } from '../sim/biped.ts';
import { createReflex, type Controller } from '../sim/controllers.ts';
import { physics, type World } from '../sim/rapier.ts';
import { Rng } from '../sim/rng.ts';
import { createWorld, DT, STEPS_PER_DECISION } from '../sim/simulation.ts';

export const SCENES = {
  walk: { label: 'Marche (1 bipède)', bipeds: 1, props: 0, walls: 0, rays: 0 },
  duel: { label: 'Cache-cache 1 contre 1, murs', bipeds: 2, props: 0, walls: 7, rays: 24 },
  tools: { label: 'Cache-cache 2 contre 2, caisses et rampes', bipeds: 4, props: 5, walls: 7, rays: 24 },
} as const;
export type SceneName = keyof typeof SCENES;

const HIDDEN = 32;
const ACTIONS = 10;

export interface Measure {
  steps: number;
  seconds: number;
  episodes: number;
}

/** Enchaîne des épisodes complets (création, capteurs, réseau factice, physique) pendant `seconds`. */
export function runScene(name: SceneName, seconds: number, episodeSeconds: number, brain = true): Measure {
  const scene = SCENES[name];
  const episodeSteps = Math.round(episodeSeconds / DT);
  const weights = new Float32Array((PROPRIOCEPTION_SIZE + HIDDEN + ACTIONS) * HIDDEN).fill(0.01);
  const start = performance.now();
  let steps = 0;
  let episodes = 0;
  let elapsed = 0;
  while (elapsed < seconds * 1000) {
    const rng = new Rng(episodes);
    const world = createWorld();
    addProps(world, scene.walls, scene.props);
    const bipeds: Biped[] = [];
    const controls: Controller[] = [];
    for (let i = 0; i < scene.bipeds; i++) {
      bipeds.push(new Biped(world, { x: (i % 2) * 2 - 1, z: i < 2 ? 0 : 2, yaw: i }));
      controls.push(createReflex('wiggle', rng));
    }
    const senses = new Float32Array(PROPRIOCEPTION_SIZE);
    for (let i = 0; i < episodeSteps; i++) {
      if (i % STEPS_PER_DECISION === 0) {
        bipeds.forEach((biped, b) => {
          if (brain) think(biped.proprioception(senses), weights);
          controls[b]!(biped, i * DT);
        });
      }
      if (scene.rays > 0 && brain && i % 10 === 0) bipeds.forEach((b) => look(world, b, scene.rays));
      world.step();
    }
    world.free();
    steps += episodeSteps;
    episodes++;
    elapsed = performance.now() - start;
  }
  return { steps, seconds: elapsed / 1000, episodes };
}

function addProps(world: World, walls: number, props: number): void {
  const R = physics();
  for (let i = 0; i < walls; i++) {
    const a = (i / walls) * Math.PI * 2;
    world.createCollider(
      R.ColliderDesc.cuboid(1.2, 0.5, 0.1)
        .setTranslation(4 * Math.sin(a), 0.5, 4 * Math.cos(a))
        .setRotation({ x: 0, y: Math.sin(a / 2), z: 0, w: Math.cos(a / 2) }),
    );
  }
  for (let i = 0; i < props; i++) {
    const body = world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(i - 2, 0.3, -1.8));
    const isRamp = i >= 3;
    const shape = isRamp
      ? R.ColliderDesc.convexHull(
          new Float32Array([
            -0.35, -0.3, -0.6, 0.35, -0.3, -0.6, -0.35, -0.3, 0.6, 0.35, -0.3, 0.6, -0.35, 0.3, 0.6,
            0.35, 0.3, 0.6,
          ]),
        )!
      : R.ColliderDesc.cuboid(0.3, 0.3, 0.3);
    world.createCollider(shape.setMass(6), body);
  }
}

let sink = 0;

/** Réseau dense à une couche cachée, uniquement pour son coût de calcul. */
function think(input: Float32Array, weights: Float32Array): void {
  let w = 0;
  for (let h = 0; h < HIDDEN; h++) {
    let sum = 0;
    for (let i = 0; i < input.length; i++) sum += input[i]! * weights[w++]!;
    sink += Math.tanh(sum);
  }
  for (let o = 0; o < ACTIONS; o++) {
    let sum = 0;
    for (let h = 0; h < HIDDEN; h++) sum += sink * weights[w + h]!;
    sink = Math.tanh(sum);
  }
}

function look(world: World, biped: Biped, rays: number): void {
  const R = physics();
  const torso = biped.bodies[0]!;
  const p = torso.translation();
  const ray = new R.Ray({ x: p.x, y: p.y + 0.3, z: p.z }, { x: 0, y: 0, z: 1 });
  for (let i = 0; i < rays; i++) {
    const a = (i / rays - 0.5) * 2.4;
    ray.dir.x = Math.sin(a);
    ray.dir.z = Math.cos(a);
    if (world.castRay(ray, 10, true, undefined, undefined, undefined, torso)) sink += 1e-9;
  }
}
