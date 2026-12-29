import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { Match, playSketch } from '../evolution/match.ts';
import { Network } from '../evolution/network.ts';
import { decodeWeights } from '../evolution/published-run.ts';
import { STRATEGY_SIZES, Strategist, type Body } from '../evolution/strategist.ts';
import { ARENA_HALF, buildWalls, createLayout, type Box } from '../sim/arena.ts';
import { Biped } from '../sim/biped.ts';
import { CHASE, PREPARATION, Referee, type Player } from '../sim/hide-and-seek.ts';
import { initPhysics } from '../sim/rapier.ts';
import { Rng } from '../sim/rng.ts';
import { createCrate, createWorld } from '../sim/simulation.ts';
import { BoxSpace, canSee, FIELD, PhysicsSpace, RANGE, type Space } from '../sim/vision.ts';

beforeAll(async () => {
  await initPhysics();
});

const viewer = { eye: { x: 0, y: 1.1, z: 0 }, gaze: { x: 0, y: 0, z: 1 }, field: FIELD };
const head = (x: number, z: number) => [{ x, y: 1.1, z }];
const wall = (height: number): Box => ({ x: 0, z: 2, halfX: 1, halfZ: 0.08, height });
const weights = (seed: number) => Network.randomWeights(STRATEGY_SIZES, new Rng(seed));

describe('voir', () => {
  const spaces: [string, (walls: Box[]) => Space][] = [
    ['brouillon', (walls) => new BoxSpace(walls)],
    [
      'vraie physique',
      (walls) => {
        const world = createWorld(true);
        buildWalls(world, walls);
        world.step();
        return new PhysicsSpace(world);
      },
    ],
  ];
  it.each(spaces)('%s : champ, portée, mur et mur bas', (_, make) => {
    const empty = make([]);
    expect(canSee(viewer, head(0, 4), empty)).toBe(true);
    expect(canSee(viewer, head(0, -4), empty)).toBe(false);
    expect(canSee(viewer, head(4, 1), empty)).toBe(false);
    expect(canSee({ ...viewer, field: Math.PI }, head(4, 1), empty)).toBe(true);
    expect(canSee(viewer, head(0, RANGE + 0.5), empty)).toBe(false);
    expect(canSee(viewer, head(0, 4), make([wall(1.25)]))).toBe(false);
    expect(canSee(viewer, head(0, 1.5), make([wall(1.25)]))).toBe(true);
    expect(canSee(viewer, head(0, 4), make([wall(0.6)]))).toBe(true);
    // Accroupi juste derrière le muret, on disparaît.
    expect(canSee(viewer, [{ x: 0, y: 0.3, z: 2.4 }], make([wall(0.6)]))).toBe(false);
  });

  it('une caisse cache, une créature non', () => {
    const world = createWorld(true);
    const low = { ...viewer, eye: { x: 0, y: 0.3, z: 0 } };
    const target = [{ x: 0, y: 0.3, z: 4 }];
    new Biped(world, { x: 0, z: 2, yaw: 0 });
    world.step();
    expect(canSee(low, target, new PhysicsSpace(world))).toBe(true);
    createCrate(world, { x: 0, z: 3, yaw: 0 });
    world.step();
    expect(canSee(low, target, new PhysicsSpace(world))).toBe(false);
    world.free();
  });

  it('les deux mondes mesurent les mêmes distances', () => {
    const { walls } = createLayout(new Rng(5), 7);
    const [flat, real] = spaces.map(([, make]) => make(walls)) as [Space, Space];
    const rng = new Rng(1);
    for (let i = 0; i < 300; i++) {
      const from = { x: rng.range(-3.9, 3.9), y: rng.range(0.3, 1.5), z: rng.range(-3.9, 3.9) };
      const a = rng.range(-Math.PI, Math.PI);
      const up = rng.range(-0.3, 0.3);
      const d = { x: Math.sin(a) * Math.cos(up), y: Math.sin(up), z: Math.cos(a) * Math.cos(up) };
      // Le vrai monde a aussi un sol : on ne regarde pas jusque-là.
      const max = d.y < 0 ? Math.min(8, (from.y / -d.y) * 0.99) : 8;
      expect(Math.abs(flat.clear(from, d, max) - real.clear(from, d, max))).toBeLessThan(1e-3);
    }
  });
});

describe('arbitre', () => {
  const player = (x: number, z: number, gazeZ = 1): Player => {
    const eye = { x, y: 1.1, z };
    return { eye, gaze: { x: 0, y: 0, z: gazeZ }, field: FIELD, visible: [eye] };
  };
  const space = new BoxSpace([]);
  const run = (hider: Player, seeker: Player) => {
    const referee = new Referee(space);
    while (!referee.over) referee.update(hider, seeker, 0.5);
    return referee;
  };
  it('être vu pendant la préparation ne coûte rien', () => {
    const referee = new Referee(space);
    while (referee.preparing) {
      referee.update(player(0, 2), player(0, 0), 0.5);
      expect(referee.spotted).toBe(false);
    }
    expect(referee.time).toBe(PREPARATION);
    expect(referee.seen).toBe(0);
  });
  it('les points suivent la vue', () => {
    expect(run(player(0, 2), player(0, 0)).hiderScore()).toBe(0);
    expect(run(player(0, 2), player(0, 0)).seen).toBe(CHASE);
    expect(run(player(0, 2), player(0, 0, -1)).hiderScore()).toBe(1);
  });
  it("sortir de l'arène fait tout perdre", () => {
    expect(run(player(ARENA_HALF + 1, 0), player(0, 0, -1)).hiderScore()).toBe(0);
    expect(run(player(0, 2), player(ARENA_HALF + 1, 0)).hiderScore()).toBe(1);
  });
});

it('aucune arène ne contient de case fermée ni de départ dans un mur', () => {
  for (let seed = 0; seed < 200; seed++) {
    const { walls, hider, seeker } = createLayout(new Rng(seed), 5 + (seed % 4));
    expect(walls).toHaveLength(4 + 5 + (seed % 4));
    const free = (x: number, z: number) =>
      walls.every((w) => Math.abs(x - w.x) > w.halfX + 0.25 || Math.abs(z - w.z) > w.halfZ + 0.25);
    const STEP = 0.25;
    const reached = new Set<string>();
    const queue = [[Math.round(hider.x / STEP), Math.round(hider.z / STEP)] as const];
    while (queue.length) {
      const [i, j] = queue.pop()!;
      const key = `${i},${j}`;
      if (reached.has(key) || !free(i * STEP, j * STEP)) continue;
      reached.add(key);
      queue.push([i + 1, j], [i - 1, j], [i, j + 1], [i, j - 1]);
    }
    expect(free(hider.x, hider.z) && free(seeker.x, seeker.z)).toBe(true);
    expect(reached.has(`${Math.round(seeker.x / STEP)},${Math.round(seeker.z / STEP)}`)).toBe(true);
  }
});

it('le cerveau de la stratégie ne préfère ni la gauche ni la droite', () => {
  const body = (x: number, z: number, yaw: number): Body => {
    const eye = { x, y: 1.1, z };
    return { eye, gaze: { x: Math.sin(yaw), y: 0, z: Math.cos(yaw) }, field: FIELD, visible: [eye], velocity: { x: 0.3 * Math.sign(x), y: 0, z: 0.4 }, fallen: false };
  };
  const side = (s: number) => {
    const mind = new Strategist(weights(4), 'hider');
    const space = new BoxSpace([{ x: s * 1, z: 2, halfX: 0.5, halfZ: 0.1, height: 2 }]);
    const command = { heading: 0, speed: 0 };
    for (let i = 0; i < 6; i++) mind.decide(command, body(s * 0.5, 0, s * 0.2), body(s * -0.6, 3, s * 2), space, i, false);
    expect(mind.sees).toBe(true);
    return command;
  };
  const left = side(1);
  const right = side(-1);
  expect(left.speed).toBeCloseTo(right.speed, 5);
  expect(left.heading).toBeCloseTo(-right.heading, 5);
});

it('même graine, même partie', () => {
  const brains = { hider: weights(1), seeker: weights(2) };
  expect(playSketch(3, brains, FIELD)).toEqual(playSketch(3, brains, FIELD));
  const file = JSON.parse(readFileSync('web/public/brains/legs.json', 'utf8'));
  const legs = { walk: decodeWeights(file.walk.weights), rise: decodeWeights(file.rise.weights) };
  const play = () => {
    const match = new Match(3, brains, legs, FIELD);
    const start = match.seeker.biped.bodies[0]!.translation();
    for (let i = 0; i < 60 * PREPARATION; i++) match.step();
    const counted = match.seeker.biped.bodies[0]!.translation();
    // Pendant la préparation, le chercheur reste sur place.
    expect(Math.hypot(counted.x - start.x, counted.z - start.z)).toBeLessThan(0.5);
    for (let i = 0; i < 120; i++) match.step();
    const at = match.bipeds.map((b) => ({ ...b.bodies[0]!.translation() }));
    match.dispose();
    return at;
  };
  expect(play()).toEqual(play());
});
