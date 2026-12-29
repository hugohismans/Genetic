import { physics, type World } from './rapier.ts';
import type { Rng } from './rng.ts';
import { Tool, type ToolKind, type ToolSpec, type Turn } from './tools.ts';

/** L'arène est un carré fermé. Dans un de ses coins, une cabane avec une ou deux portes. */
export const ARENA_HALF = 4;
/** Plus haut que les yeux et que la tête : on ne voit pas par-dessus, sauf perché sur une rampe. */
export const WALL_HEIGHT = 1.25;
export const DOOR = 0.9;
const WALL_HALF = 0.08;
/** Passage laissé libre autour des murs isolés. */
const PASSAGE = 0.9;
const BODY = 0.35;

/** Un pavé aligné sur les axes, posé au sol. */
export interface Box {
  x: number;
  z: number;
  halfX: number;
  halfZ: number;
  height: number;
}

export interface Place {
  x: number;
  z: number;
  yaw: number;
}

export interface Layout {
  walls: Box[];
  tools: ToolSpec[];
  hiders: Place[];
  seekers: Place[];
}

/** Tire une arène où chaque équipe a `team` joueurs. */
export function createLayout(rng: Rng, team: number): Layout {
  // La cabane se dessine dans le coin positif, puis on la retourne vers un coin au hasard.
  const inner = ARENA_HALF - rng.range(2.8, 3.6);
  const doors = rng.next() < 0.6 ? 1 : 2;
  const first = rng.next() < 0.5;
  const cabin = [
    ...side(inner, doors === 2 || first ? rng : null).map((w) => ({ ...w, x: inner, halfX: WALL_HALF })),
    ...side(inner, doors === 2 || !first ? rng : null).map(({ z, halfZ, height }) => ({
      x: z, halfX: halfZ, z: inner, halfZ: WALL_HALF, height,
    })),
  ];
  const walls = [...border(), ...cabin];
  const inCabin = () => rng.range(inner, ARENA_HALF);
  const anywhere = () => rng.range(-ARENA_HALF, ARENA_HALF);
  const outside = (x: number, z: number) => x < inner || z < inner;

  for (let left = 2 + Math.floor(rng.next() * 2), tries = 0; left > 0 && tries < 60; tries++) {
    const long = rng.range(0.7, 1.2);
    const wall = { x: anywhere(), z: anywhere(), halfX: WALL_HALF, halfZ: long, height: WALL_HEIGHT };
    if (rng.next() < 0.5) [wall.halfX, wall.halfZ] = [wall.halfZ, wall.halfX];
    if (!outside(wall.x, wall.z) || walls.some((w) => touching(w, wall, PASSAGE))) continue;
    walls.push(wall);
    left--;
  }

  const taken: Box[] = [...walls];
  const tools: ToolSpec[] = [];
  const drop = (kind: ToolKind, inside: boolean) => {
    for (let tries = 0; tries < 80; tries++) {
      const [x, z] = inside ? [inCabin(), inCabin()] : [anywhere(), anywhere()];
      const tool = new Tool({ kind, x, z, turn: Math.floor(rng.next() * 4) as Turn });
      const box = { x, z, halfX: tool.halfX, halfZ: tool.halfZ, height: 1 };
      if ((!inside && !outside(x, z)) || taken.some((w) => touching(w, box, 0.06))) continue;
      taken.push(box);
      tools.push({ kind, x, z, turn: tool.turn });
      return;
    }
  };
  for (let i = 0; i < doors; i++) drop('crate', true);
  if (rng.next() < 0.5) drop('crate', false);
  drop('ramp', false);

  const stand = (home: boolean): Place => {
    let spot = { x: 0, z: 0 };
    for (let tries = 0; tries < 200; tries++) {
      spot = home ? { x: inCabin(), z: inCabin() } : { x: anywhere(), z: anywhere() };
      const box = { ...spot, halfX: BODY, halfZ: BODY, height: 1 };
      if ((!home && !outside(spot.x, spot.z)) || taken.some((w) => touching(w, box, 0.05))) continue;
      taken.push(box);
      break;
    }
    return { ...spot, yaw: rng.range(-Math.PI, Math.PI) };
  };
  const hiders = Array.from({ length: team }, () => stand(rng.next() < 0.6));
  const seekers = Array.from({ length: team }, () => stand(false));

  const flipX = rng.next() < 0.5 ? -1 : 1;
  const flipZ = rng.next() < 0.5 ? -1 : 1;
  const flip = <T extends { x: number; z: number }>(p: T): T => ({ ...p, x: p.x * flipX, z: p.z * flipZ });
  return {
    walls: walls.map(flip),
    tools: tools.map((t) => {
      const mirrored = t.turn % 2 ? flipX < 0 : flipZ < 0;
      return { ...flip(t), turn: (mirrored ? (t.turn + 2) % 4 : t.turn) as Turn };
    }),
    hiders: hiders.map(flip),
    seekers: seekers.map(flip),
  };
}

export function buildWalls(world: World, walls: readonly Box[]): void {
  const R = physics();
  for (const { x, z, halfX, halfZ, height } of walls) {
    world.createCollider(
      R.ColliderDesc.cuboid(halfX, height / 2, halfZ).setTranslation(x, height / 2, z).setFriction(0.4),
    );
  }
}

/** Un côté de la cabane, le long de Z : plein, ou percé d'une porte. */
function side(inner: number, door: Rng | null): Box[] {
  const span = (from: number, to: number): Box => ({
    x: 0, z: (from + to) / 2, halfX: 0, halfZ: (to - from) / 2, height: WALL_HEIGHT,
  });
  const start = inner - WALL_HALF;
  if (!door) return [span(start, ARENA_HALF)];
  const at = door.range(inner + 0.4 + DOOR / 2, ARENA_HALF - 0.4 - DOOR / 2);
  return [span(start, at - DOOR / 2), span(at + DOOR / 2, ARENA_HALF)];
}

function border(): Box[] {
  const at = ARENA_HALF + WALL_HALF;
  const long = ARENA_HALF + 2 * WALL_HALF;
  const wall = { height: WALL_HEIGHT };
  return [-1, 1].flatMap((s) => [
    { ...wall, x: s * at, z: 0, halfX: WALL_HALF, halfZ: long },
    { ...wall, x: 0, z: s * at, halfX: long, halfZ: WALL_HALF },
  ]);
}

/** Deux pavés à moins de `gap` l'un de l'autre. */
export function touching(a: Box, b: Box, gap = 0): boolean {
  return Math.abs(a.x - b.x) < a.halfX + b.halfX + gap && Math.abs(a.z - b.z) < a.halfZ + b.halfZ + gap;
}
