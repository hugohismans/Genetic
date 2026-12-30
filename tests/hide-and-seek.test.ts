import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { Match, playSketch } from '../evolution/match.ts';
import { Network } from '../evolution/network.ts';
import { decodeWeights } from '../evolution/published-run.ts';
import { STRATEGY_SIZES, Strategist, type Body } from '../evolution/strategist.ts';
import { ARENA_HALF, buildWalls, createLayout, touching, type Box } from '../sim/arena.ts';
import { Biped } from '../sim/biped.ts';
import { CHASE, oddsAt, PREPARATION, Referee, type Player } from '../sim/hide-and-seek.ts';
import { initPhysics } from '../sim/rapier.ts';
import { Rng } from '../sim/rng.ts';
import { createCrate, createWorld } from '../sim/simulation.ts';
import { createTool, Tool } from '../sim/tools.ts';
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

  it('les deux mondes mesurent les mêmes distances, et reconnaissent les outils', () => {
    const { walls, tools: specs } = createLayout(new Rng(5), 1);
    const tools = specs.map((spec) => new Tool(spec));
    const world = createWorld(true);
    buildWalls(world, walls);
    const bodies = tools.map((tool) => [tool, createTool(world, tool)] as const);
    for (let i = 0; i < 30; i++) world.step();
    const flat = new BoxSpace(walls, tools);
    const real = new PhysicsSpace(world, bodies);
    const rng = new Rng(1);
    let grazes = 0;
    for (let i = 0; i < 300; i++) {
      const from = { x: rng.range(-3.9, 3.9), y: rng.range(0.3, 1.5), z: rng.range(-3.9, 3.9) };
      const a = rng.range(-Math.PI, Math.PI);
      const up = rng.range(-0.3, 0.3);
      const d = { x: Math.sin(a) * Math.cos(up), y: Math.sin(up), z: Math.cos(a) * Math.cos(up) };
      if (tools.some((t) => t.distance(from.x, from.z) < 0.1)) continue;
      // Le vrai monde a aussi un sol : on ne regarde pas jusque-là. La rampe se compare à plat, plus bas.
      const max = d.y < 0 ? Math.min(8, (from.y / -d.y) * 0.99) : 8;
      if (real.look(from, d, max).kind !== 'ramp' && flat.look(from, d, max).kind !== 'ramp') {
        if (Math.abs(flat.clear(from, d, max) - real.clear(from, d, max)) > 0.03) grazes++;
      }
      const low = { ...from, y: 0.2 };
      const level = { x: Math.sin(a), y: 0, z: Math.cos(a) };
      const [seen, felt] = [flat.look(low, level, 8), real.look(low, level, 8)];
      // Rasant un coin arrondi, l'un touche et l'autre passe.
      if (Math.abs(seen.distance - felt.distance) > 0.06) grazes++;
      else expect(seen.kind).toBe(felt.kind);
    }
    expect(grazes).toBeLessThan(6);
    world.free();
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
    while (!referee.over) referee.update([hider], [seeker], 0.5);
    return referee;
  };
  it('être vu pendant la préparation ne coûte rien', () => {
    const referee = new Referee(space);
    while (referee.preparing) {
      referee.update([player(0, 2)], [player(0, 0)], 0.5);
      expect(referee.spotted).toEqual([false]);
    }
    expect(referee.time).toBe(PREPARATION);
    expect(referee.seen).toBe(0);
  });
  it('les points suivent la vue', () => {
    expect(run(player(0, 2), player(0, 0)).hiderScore()).toBe(0);
    expect(run(player(0, 2), player(0, 0)).seen).toBe(CHASE);
    expect(run(player(0, 2), player(0, 0, -1)).hiderScore()).toBe(1);
  });
  it('à deux contre deux, chaque cacheur compte pour moitié', () => {
    const referee = new Referee(space);
    while (!referee.over) referee.update([player(0, 2), player(0, -2)], [player(0, 0), player(0, 1)], 0.5);
    expect(referee.hiderScore()).toBe(0.5);
    expect(referee.spotted).toEqual([true, false]);
  });
  it("sortir de l'arène fait tout perdre", () => {
    expect(run(player(ARENA_HALF + 1, 0), player(0, 0, -1)).hiderScore()).toBe(0);
    expect(run(player(0, 2), player(ARENA_HALF + 1, 0)).hiderScore()).toBe(1);
  });
});

it('aucune arène ne contient de recoin fermé, ni rien qui se chevauche au départ', () => {
  for (let seed = 0; seed < 200; seed++) {
    const { walls, tools: specs, hiders, seekers } = createLayout(new Rng(seed), 2, (seed % 2) * 0.8);
    const tools = specs.map((spec) => new Tool(spec));
    expect(tools.filter((t) => t.kind === 'ramp')).toHaveLength(1);
    expect(tools.some((t) => t.kind === 'crate')).toBe(true);
    tools.forEach((t, i) => {
      const box = { x: t.x, z: t.z, halfX: t.halfX, halfZ: t.halfZ, height: 1 };
      expect(walls.some((w) => touching(w, box))).toBe(false);
      expect(tools.slice(i + 1).some((o) => touching(box, { ...o, height: 1 }))).toBe(false);
      expect([...hiders, ...seekers].some((p) => t.distance(p.x, p.z) < 0.25)).toBe(false);
    });
    const free = (x: number, z: number) =>
      walls.every((w) => Math.abs(x - w.x) > w.halfX + 0.25 || Math.abs(z - w.z) > w.halfZ + 0.25);
    const STEP = 0.1;
    const hider = hiders[0]!;
    const reached = new Set<string>();
    const queue = [[Math.round(hider.x / STEP), Math.round(hider.z / STEP)] as const];
    while (queue.length) {
      const [i, j] = queue.pop()!;
      const key = `${i},${j}`;
      if (reached.has(key) || !free(i * STEP, j * STEP)) continue;
      reached.add(key);
      queue.push([i + 1, j], [i - 1, j], [i, j + 1], [i, j - 1]);
    }
    for (const { x, z } of [...hiders, ...seekers]) {
      expect(free(x, z)).toBe(true);
      expect(reached.has(`${Math.round(x / STEP)},${Math.round(z / STEP)}`)).toBe(true);
    }
  }
});

it("le handicap élargit le regard, puis ouvre une porte qu'aucune caisse ne peut boucher", () => {
  expect(oddsAt(0)).toEqual({ seekerField: Math.PI / 3, spareDoor: 0 });
  expect(oddsAt(1)).toEqual({ seekerField: Math.PI, spareDoor: 0 });
  expect(oddsAt(2)).toEqual({ seekerField: Math.PI, spareDoor: 0.8 });
  for (let seed = 0; seed < 50; seed++) {
    const { walls, tools } = createLayout(new Rng(seed), 1, 1);
    const cabin = walls.slice(4, 8);
    // Deux côtés, chacun coupé en deux par sa porte.
    expect(cabin.filter((w) => w.halfX < 0.1)).toHaveLength(2);
    expect(cabin.filter((w) => w.halfZ < 0.1)).toHaveLength(2);
    const [x, z] = [cabin[0]!.x, cabin[2]!.z];
    const inside = tools.filter((t) => t.kind === 'crate' && t.x * Math.sign(x) > Math.abs(x) && t.z * Math.sign(z) > Math.abs(z));
    expect(inside.length).toBeLessThanOrEqual(1);
  }
});

it('le cerveau de la stratégie ne préfère ni la gauche ni la droite', () => {
  const body = (x: number, z: number, yaw: number): Body => {
    const eye = { x, y: 1.1, z };
    return { eye, gaze: { x: Math.sin(yaw), y: 0, z: Math.cos(yaw) }, field: FIELD, visible: [eye], velocity: { x: 0.3 * Math.sign(x), y: 0, z: 0.4 }, fallen: false, ground: 0 };
  };
  const side = (s: number) => {
    const mind = new Strategist(weights(4), 'hider');
    const tools = [new Tool({ kind: 'crate', x: s * 1.2, z: 0.4, turn: 0 }), new Tool({ kind: 'ramp', x: s * -2, z: 1, turn: s > 0 ? 1 : 3 })];
    const space = new BoxSpace([{ x: s * 1, z: 2, halfX: 0.5, halfZ: 0.1, height: 2 }], tools);
    const foes = [body(s * -0.6, 3, s * 2)];
    const friends = [body(s * 0.2, 2, 0)];
    const command = { heading: 0, speed: 0 };
    let key = 0;
    for (let time = 0; time < 6; time++) key = mind.decide(command, body(s * 0.5, 0, s * 0.2), { foes, friends, tools, space, time });
    expect(mind.sees).toBe(true);
    return { ...command, key };
  };
  const left = side(1);
  const right = side(-1);
  expect(left.speed).toBeCloseTo(right.speed, 5);
  expect(left.key).toBeCloseTo(right.key, 5);
  expect(left.heading).toBeCloseTo(-right.heading, 5);
});

it('même graine, même partie', () => {
  const brains = { hider: weights(1), seeker: weights(2) };
  const rules = { seed: 3, team: 2, ...oddsAt(1.5) };
  expect(playSketch(rules, brains)).toEqual(playSketch(rules, brains));
  const file = JSON.parse(readFileSync('web/public/brains/legs.json', 'utf8'));
  const legs = { walk: decodeWeights(file.walk.weights), rise: decodeWeights(file.rise.weights) };
  const play = () => {
    const match = new Match(rules, brains, legs);
    const seekers = match.players.filter((p) => p.role === 'seeker').map((p) => p.body.biped.bodies[0]!);
    expect(seekers).toHaveLength(2);
    const start = seekers.map((b) => b.translation());
    for (let i = 0; i < 60 * 3; i++) match.step();
    // Pendant la préparation, les chercheurs restent sur place.
    seekers.forEach((b, i) => {
      const now = b.translation();
      expect(Math.hypot(now.x - start[i]!.x, now.z - start[i]!.z)).toBeLessThan(0.5);
    });
    const at = [...match.bipeds.map((b) => b.bodies[0]!), ...match.crates].map((b) => ({ ...b.translation() }));
    match.dispose();
    return at;
  };
  expect(play()).toEqual(play());
});
