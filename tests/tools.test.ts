import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { Creature, type LegWeights } from '../evolution/creature.ts';
import { decodeWeights } from '../evolution/published-run.ts';
import { Pawn } from '../evolution/sketch.ts';
import { buildWalls, DOOR, WALL_HEIGHT, type Box } from '../sim/arena.ts';
import { initPhysics } from '../sim/rapier.ts';
import { Rng } from '../sim/rng.ts';
import { createWorld, STEPS_PER_DECISION } from '../sim/simulation.ts';
import { createTool, RAMP, RAMP_LENGTH, Tool, toolInReach, LOCK_TIME, type ToolSpec } from '../sim/tools.ts';
import { BoxSpace, canSee, FIELD } from '../sim/vision.ts';

let legs: LegWeights;
beforeAll(async () => {
  await initPhysics();
  const file = JSON.parse(readFileSync('web/public/brains/legs.json', 'utf8'));
  legs = { walk: decodeWeights(file.walk.weights), rise: decodeWeights(file.rise.weights) };
});

describe('verrous', () => {
  const crate = () => new Tool({ kind: 'crate', x: 0, z: 0, turn: 0 });
  /** Tient le verrou pendant `seconds`, tandis que l'outil glisse de `slide` par tour. */
  const hold = (tool: Tool, team: 'hider' | 'seeker', seconds: number, slide = 0) => {
    for (let t = 0; t < seconds; t += 0.1) {
      tool.x += slide;
      tool.watch();
      tool.turnKey(team, 1, 0.1);
    }
  };
  it("seule l'équipe qui a verrouillé peut libérer", () => {
    const tool = crate();
    hold(tool, 'hider', LOCK_TIME + 0.5);
    expect(tool.owner).toBe('hider');
    tool.turnKey('seeker', -1, 0.1);
    hold(tool, 'seeker', LOCK_TIME + 0.5);
    expect(tool.owner).toBe('hider');
    tool.turnKey('hider', -1, 0.1);
    expect(tool.owner).toBeNull();
  });
  it('un verrou se ferme en une seconde de geste continu, sur un outil immobile', () => {
    const tool = crate();
    hold(tool, 'hider', LOCK_TIME - 0.3);
    expect(tool.owner).toBeNull();
    // Lâcher fait tout recommencer.
    for (let i = 0; i < 2; i++) tool.watch();
    hold(tool, 'hider', LOCK_TIME - 0.3);
    expect(tool.owner).toBeNull();
    const pushed = crate();
    hold(pushed, 'hider', 3, 0.08);
    expect(pushed.owner).toBeNull();
    hold(pushed, 'hider', LOCK_TIME + 0.5);
    expect(pushed.owner).toBe('hider');
  });
  it('on ne manie que ce qui est à portée, au plus près', () => {
    const near = crate();
    const far = new Tool({ kind: 'crate', x: 2, z: 0, turn: 0 });
    expect(toolInReach([far, near], 0.9, 0)).toBe(near);
    expect(toolInReach([far, near], -2, 0)).toBeNull();
  });
});

it('perché sur la rampe, on voit derrière un mur', () => {
  const wall: Box = { x: 0, z: 1, halfX: 2, halfZ: 0.08, height: WALL_HEIGHT };
  const target = [{ x: 0, y: 1.1, z: 2.5 }];
  const from = (y: number) => ({ eye: { x: 0, y, z: 0 }, gaze: { x: 0, y: 0, z: 1 }, field: FIELD });
  const space = new BoxSpace([wall]);
  expect(canSee(from(1.1), target, space)).toBe(false);
  expect(canSee(from(1.1 + RAMP.height), target, space)).toBe(true);
});

/** Marche tout droit vers +Z pendant `seconds`, face à cet outil, avec un vrai corps ou un pion. */
function walkInto(real: boolean, spec: ToolSpec, walls: Box[], locked: boolean, seconds: number, haltAt = Infinity): { tool: Tool; top: number; falls: number } {
  const tool = new Tool(spec);
  if (locked) tool.owner = 'hider';
  const place = { x: 0.1, z: 0, yaw: 0.2 };
  let top = 0;
  let falls = 0;
  /** Regarde où il en est, et l'arrête à la hauteur voulue. */
  const check = ({ ground, fallen, command }: Pawn | Creature) => {
    top = Math.max(top, ground);
    if (ground > haltAt) command.speed = 0;
    if (fallen) falls++;
  };
  if (!real) {
    // Une graine où il ne trébuche pas en route : ses chutes sont tirées au sort.
    const pawn = new Pawn(place, new Rng(4));
    Object.assign(pawn.command, { heading: 0, speed: 0.8 });
    for (let i = 0; i < 30 * seconds; i++) {
      pawn.step(1 / 30, walls, [tool], [pawn]);
      check(pawn);
    }
    return { tool, top, falls };
  }
  const world = createWorld(true);
  buildWalls(world, walls);
  const body = createTool(world, tool);
  body.lockTranslations(locked, true);
  const creature = new Creature(world, place, legs);
  Object.assign(creature.command, { heading: 0, speed: 0.8 });
  for (let i = 0; i < 60 * seconds; i++) {
    if (i % STEPS_PER_DECISION === 0) creature.legs.decide();
    world.step();
    creature.observe();
    check(creature);
  }
  tool.x = body.translation().x;
  tool.z = body.translation().z;
  world.free();
  return { tool, top, falls };
}

describe.each([['vraie physique', true], ['pion', false]] as const)('%s', (_, real) => {
  const crate: ToolSpec = { kind: 'crate', x: 0, z: 1.2, turn: 0 };
  it('une caisse se pousse, sauf verrouillée', () => {
    expect(walkInto(real, crate, [], false, 5).tool.z).toBeGreaterThan(2.5);
    expect(walkInto(real, crate, [], true, 4).tool.z).toBeCloseTo(1.2, 2);
  });
  it("une caisse poussée dans une porte la bouche au lieu de la traverser", () => {
    const beside = (side: number): Box => ({ x: side * (DOOR / 2 + 1), z: 2.4, halfX: 1, halfZ: 0.08, height: WALL_HEIGHT });
    const { tool } = walkInto(real, crate, [beside(-1), beside(1)], false, 7);
    expect(tool.z).toBeGreaterThan(1.6);
    expect(tool.z + tool.halfZ).toBeLessThan(2.4);
  });
  it('on monte sur une rampe en la prenant par le bas', () => {
    const ramp: ToolSpec = { kind: 'ramp', x: 0, z: 0.5 + RAMP_LENGTH / 2, turn: 0 };
    expect(walkInto(real, ramp, [], true, 6).top).toBeGreaterThan(0.8 * RAMP.height);
    expect(walkInto(real, { ...ramp, turn: 2 }, [], true, 6).top).toBeLessThan(0.3 * RAMP.height);
  });
  it('on monte une pente deux fois moins vite qu\'à plat', () => {
    const ramp: ToolSpec = { kind: 'ramp', x: 0, z: 0.5 + RAMP_LENGTH / 2, turn: 0 };
    expect(walkInto(real, ramp, [], true, 3).top).toBeLessThan(0.7 * RAMP.height);
    expect(walkInto(real, ramp, [], true, 7).top).toBeGreaterThan(0.9 * RAMP.height);
  });
  it("on tient debout sur le plateau, mais s'arrêter dans la pente fait basculer", () => {
    const ramp: ToolSpec = { kind: 'ramp', x: 0, z: 0.5 + RAMP_LENGTH / 2, turn: 0 };
    expect(walkInto(real, ramp, [], true, 12, 0.43).falls).toBe(0);
    expect(walkInto(real, ramp, [], true, 12, 0.3).falls).toBeGreaterThan(0);
  });
});
