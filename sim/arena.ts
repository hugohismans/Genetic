import { physics, type World } from './rapier.ts';
import type { Rng } from './rng.ts';
import { CRATE, RAMP_LENGTH, Tool, type ToolKind, type ToolSpec, type Turn } from './tools.ts';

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

/** Tire une arène où chaque équipe a `team` joueurs. `spareDoor` : chance d'une porte de plus, sans caisse. */
export function createLayout(rng: Rng, team: number, spareDoor = 0): Layout {
  // La cabane se dessine dans le coin positif, puis on la retourne vers un coin au hasard.
  const inner = ARENA_HALF - rng.range(2.8, 3.6);
  const doorAt = () => rng.range(inner + 0.4 + DOOR / 2, ARENA_HALF - 0.4 - DOOR / 2);
  const spare = rng.next() < spareDoor;
  const both = spare || rng.next() < 0.2;
  const first = rng.next() < 0.5;
  // Une porte dans le mur qui longe Z, dans celui qui longe X, ou dans les deux.
  const doorZ = both || first ? doorAt() : null;
  const doorX = both || !first ? doorAt() : null;
  const cabin = [
    ...side(inner, doorZ).map(([at, half]) => ({ x: inner, z: at, halfX: WALL_HALF, halfZ: half, height: WALL_HEIGHT })),
    ...side(inner, doorX).map(([at, half]) => ({ x: at, z: inner, halfX: half, halfZ: WALL_HALF, height: WALL_HEIGHT })),
  ];
  const walls = [...border(), ...cabin];
  const inCabin = () => rng.range(inner, ARENA_HALF);
  const anywhere = () => rng.range(-ARENA_HALF, ARENA_HALF);
  const outside = (x: number, z: number) => x < inner || z < inner;

  for (let left = 1 + Math.floor(rng.next() * 2), tries = 0; left > 0 && tries < 60; tries++) {
    const long = rng.range(0.7, 1.2);
    const wall = { x: anywhere(), z: anywhere(), halfX: WALL_HALF, halfZ: long, height: WALL_HEIGHT };
    if (rng.next() < 0.5) [wall.halfX, wall.halfZ] = [wall.halfZ, wall.halfX];
    if (!outside(wall.x, wall.z) || walls.some((w) => touching(w, wall, PASSAGE))) continue;
    walls.push(wall);
    left--;
  }

  const taken: Box[] = [...walls];
  const tools: ToolSpec[] = [];
  /** Essaie des endroits tirés au sort jusqu'à en trouver un de libre. */
  const drop = (kind: ToolKind, turn: Turn, spot: () => { x: number; z: number }) => {
    for (let tries = 0; tries < 80; tries++) {
      const tool = new Tool({ kind, ...spot(), turn });
      const { x, z, halfX, halfZ } = tool;
      const box = { x, z, halfX, halfZ, height: 1 };
      if (taken.some((w) => touching(w, box, 0.02))) continue;
      taken.push(box);
      tools.push({ kind, x, z, turn });
      return true;
    }
    return false;
  };
  // Une caisse par porte, sauf la porte en trop, dans la cabane, assez loin de l'ouverture pour laisser passer : c'est à eux de la fermer.
  const behind = () => inner + WALL_HALF + CRATE.thick + rng.range(0.5, 1.4);
  const beside = (door: number) => door + rng.range(-0.3, 0.3);
  if (doorZ !== null && !(spare && first)) drop('crate', 1, () => ({ x: behind(), z: beside(doorZ) }));
  if (doorX !== null && !(spare && !first)) drop('crate', 0, () => ({ x: beside(doorX), z: behind() }));
  const open = () => {
    const spot = { x: anywhere(), z: anywhere() };
    return outside(spot.x, spot.z) ? spot : { x: anywhere(), z: rng.range(-ARENA_HALF, inner) };
  };
  if (rng.next() < 0.5) drop('crate', rng.next() < 0.5 ? 0 : 1, open);
  // La rampe est tournée vers la cabane : d'ailleurs, on ne verrait presque rien par-dessus ses murs.
  const alongX = rng.next() < 0.5;
  const facing = () => {
    const back = inner - WALL_HALF - RAMP_LENGTH / 2 - rng.range(0.05, 0.8);
    const across = rng.range(inner, ARENA_HALF);
    return alongX ? { x: back, z: across } : { x: across, z: back };
  };
  const placed = drop('ramp', alongX ? 1 : 0, facing);
  if (!placed) drop('ramp', Math.floor(rng.next() * 4) as Turn, open);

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
  const hiders = Array.from({ length: team }, () => stand(true));
  // Les chercheurs partent souvent du pied de la rampe.
  const ramp = tools.find((t) => t.kind === 'ramp');
  const atFoot = (): Place | null => {
    if (!ramp) return null;
    const up = (ramp.turn * Math.PI) / 2;
    for (let tries = 0; tries < 40; tries++) {
      const back = RAMP_LENGTH / 2 + rng.range(0.4, 1.2);
      const aside = rng.range(-0.5, 0.5);
      const x = ramp.x - back * Math.sin(up) + aside * Math.cos(up);
      const z = ramp.z - back * Math.cos(up) - aside * Math.sin(up);
      const box = { x, z, halfX: BODY, halfZ: BODY, height: 1 };
      if (Math.max(Math.abs(x), Math.abs(z)) > ARENA_HALF - BODY || !outside(x, z)) continue;
      if (taken.some((w) => touching(w, box, 0.02))) continue;
      taken.push(box);
      return { x, z, yaw: rng.range(-Math.PI, Math.PI) };
    }
    return null;
  };
  const seekers = Array.from({ length: team }, () => (rng.next() < 0.5 ? atFoot() : null) ?? stand(false));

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

/** Un côté de la cabane : le milieu et la demi-longueur de chaque pan de mur, de part et d'autre de la porte. */
function side(inner: number, door: number | null): [number, number][] {
  const span = (from: number, to: number): [number, number] => [(from + to) / 2, (to - from) / 2];
  const start = inner - WALL_HALF;
  if (door === null) return [span(start, ARENA_HALF)];
  return [span(start, door - DOOR / 2), span(door + DOOR / 2, ARENA_HALF)];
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
