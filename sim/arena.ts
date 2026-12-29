import { physics, type World } from './rapier.ts';
import type { Rng } from './rng.ts';

/** L'arène est un carré fermé, découpé en 4 × 4 cases. Les murs intérieurs suivent ce quadrillage. */
export const ARENA_HALF = 4;
const CELLS = 4;
const CELL = (2 * ARENA_HALF) / CELLS;
/** Plus haut que les yeux et que la tête : on ne voit pas par-dessus. */
export const WALL_HEIGHT = 1.25;
const WALL_HALF = 0.08;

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
  hider: Place;
  seeker: Place;
}

const center = (i: number) => -ARENA_HALF + (i + 0.5) * CELL;

/** Tire une arène : `inner` murs entre les cases, sans jamais isoler une case, et deux départs. */
export function createLayout(rng: Rng, inner: number): Layout {
  const doors: { a: number; b: number; wall: Box }[] = [];
  for (let row = 0; row < CELLS; row++) {
    for (let col = 0; col < CELLS; col++) {
      const cell = row * CELLS + col;
      const edge = { halfX: WALL_HALF, halfZ: WALL_HALF, height: WALL_HEIGHT };
      const half = CELL / 2 + WALL_HALF;
      if (col < CELLS - 1) {
        doors.push({ a: cell, b: cell + 1, wall: { ...edge, x: center(col) + CELL / 2, z: center(row), halfZ: half } });
      }
      if (row < CELLS - 1) {
        doors.push({ a: cell, b: cell + CELLS, wall: { ...edge, x: center(col), z: center(row) + CELL / 2, halfX: half } });
      }
    }
  }
  shuffle(doors, rng);
  const walls = border();
  const open = [...doors];
  let left = inner;
  for (const door of doors) {
    if (left === 0) break;
    const others = open.filter((d) => d !== door);
    if (!connected(others)) continue;
    open.splice(open.indexOf(door), 1);
    walls.push(door.wall);
    left--;
  }
  const cells = Array.from({ length: CELLS * CELLS }, (_, i) => i);
  shuffle(cells, rng);
  const place = (cell: number): Place => ({
    x: center(cell % CELLS) + rng.range(-0.4, 0.4),
    z: center(Math.floor(cell / CELLS)) + rng.range(-0.4, 0.4),
    yaw: rng.range(-Math.PI, Math.PI),
  });
  return { walls, hider: place(cells[0]!), seeker: place(cells[1]!) };
}

export function buildWalls(world: World, walls: readonly Box[]): void {
  const R = physics();
  for (const { x, z, halfX, halfZ, height } of walls) {
    world.createCollider(
      R.ColliderDesc.cuboid(halfX, height / 2, halfZ).setTranslation(x, height / 2, z).setFriction(0.4),
    );
  }
}

function border(): Box[] {
  const at = ARENA_HALF + WALL_HALF;
  const long = ARENA_HALF + 2 * WALL_HALF;
  const side = { height: WALL_HEIGHT };
  return [-1, 1].flatMap((s) => [
    { ...side, x: s * at, z: 0, halfX: WALL_HALF, halfZ: long },
    { ...side, x: 0, z: s * at, halfX: long, halfZ: WALL_HALF },
  ]);
}

/** Peut-on aller partout en passant par ces ouvertures ? */
function connected(open: readonly { a: number; b: number }[]): boolean {
  const reached = new Set([0]);
  for (let grown = true; grown; ) {
    grown = false;
    for (const { a, b } of open) {
      if (reached.has(a) === reached.has(b)) continue;
      reached.add(a).add(b);
      grown = true;
    }
  }
  return reached.size === CELLS * CELLS;
}

function shuffle<T>(items: T[], rng: Rng): void {
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(rng.next() * (i + 1));
    [items[i], items[j]] = [items[j]!, items[i]!];
  }
}
