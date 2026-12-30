import { buildWalls, createLayout, type Layout } from '../sim/arena.ts';
import type { Biped } from '../sim/biped.ts';
import { Referee, type Role } from '../sim/hide-and-seek.ts';
import type { RigidBody, World } from '../sim/rapier.ts';
import { Rng } from '../sim/rng.ts';
import { Scene } from '../sim/scene.ts';
import { createWorld, DT, STEP_HZ, STEPS_PER_DECISION } from '../sim/simulation.ts';
import { createTool, Tool, toolInReach } from '../sim/tools.ts';
import { BoxSpace, PhysicsSpace, type Space } from '../sim/vision.ts';
import { Creature, type LegWeights } from './creature.ts';
import { Pawn } from './sketch.ts';
import { STRATEGY_HZ, Strategist, type Body } from './strategist.ts';
import type { Command } from './walker.ts';

const STEPS_PER_THOUGHT = STEP_HZ / STRATEGY_HZ;

export interface Brains {
  hider: Float32Array;
  seeker: Float32Array;
}

/** Ce qui définit une partie, à part les cerveaux. */
export interface MatchRules {
  seed: number;
  /** Joueurs par équipe. */
  team: number;
  /** Largeur du regard des chercheurs, en radians. */
  seekerField: number;
}

/** Les cacheurs gagnent s'ils sont restés invisibles au moins la moitié du temps. */
export const hiderWins = (hidden: number) => hidden >= 0.5;

export interface Player<B extends Body = Body> {
  role: Role;
  body: B;
  mind: Strategist;
}

/** Les joueurs d'une partie, cacheurs d'abord. Une équipe partage le même cerveau appris, chacun avec sa mémoire. */
function gather<B extends Body>(layout: Layout, brains: Brains, make: (place: Layout['hiders'][number], role: Role) => B): Player<B>[] {
  const team = (role: Role, places: Layout['hiders']) =>
    places.map((place) => ({ role, body: make(place, role), mind: new Strategist(brains[role], role) }));
  return [...team('hider', layout.hiders), ...team('seeker', layout.seekers)];
}

/** Un tour de jeu : l'arbitre regarde, puis chacun décide. */
export class Table<B extends Body & { command: Command }> {
  readonly referee: Referee;
  readonly players: readonly Player<B>[];
  readonly tools: readonly Tool[];
  readonly space: Space;
  private readonly teams: Record<Role, B[]>;

  constructor(players: readonly Player<B>[], tools: readonly Tool[], space: Space) {
    this.players = players;
    this.tools = tools;
    this.space = space;
    this.referee = new Referee(space);
    const bodies = (role: Role) => players.filter((p) => p.role === role).map((p) => p.body);
    this.teams = { hider: bodies('hider'), seeker: bodies('seeker') };
  }

  turn(): void {
    const { referee, players, tools, space, teams } = this;
    for (const tool of tools) tool.watch();
    referee.update(teams.hider, teams.seeker, 1 / STRATEGY_HZ);
    const { time, preparing } = referee;
    for (const { role, body, mind } of players) {
      if (preparing && role === 'seeker') {
        mind.wait(body.command);
        continue;
      }
      const foes = teams[role === 'hider' ? 'seeker' : 'hider'];
      const friends = teams[role].filter((b) => b !== body);
      const key = mind.decide(body.command, body, { foes, friends, tools, space, time });
      if (key !== 0) toolInReach(tools, body.eye.x, body.eye.z)?.turnKey(role, key, 1 / STRATEGY_HZ);
    }
  }
}

/** La vraie partie : des corps physiques dans une arène. La même pour l'entraînement et le site. */
export class Match extends Scene {
  readonly world: World;
  readonly layout: Layout;
  readonly players: readonly Player<Creature>[];
  readonly bipeds: readonly Biped[];
  readonly tools: readonly Tool[];
  readonly crates: readonly RigidBody[];
  readonly referee: Referee;
  readonly space: Space;
  steps = 0;
  protected override readonly reachThrough = true;
  private readonly table: Table<Creature>;

  constructor({ seed, team, seekerField }: MatchRules, brains: Brains, legs: LegWeights) {
    super();
    this.layout = createLayout(new Rng(seed), team);
    this.world = createWorld(true);
    buildWalls(this.world, this.layout.walls);
    this.tools = this.layout.tools.map((spec) => new Tool(spec));
    this.crates = this.tools.map((tool) => createTool(this.world, tool));
    // Sans un premier pas, les rayons de vision ne verraient pas encore les murs.
    this.world.step();
    this.players = gather(this.layout, brains, (place, role) =>
      new Creature(this.world, place, legs, role === 'seeker' ? seekerField : undefined),
    );
    this.bipeds = this.players.map((p) => p.body.biped);
    this.space = new PhysicsSpace(this.world, this.tools.map((tool, i) => [tool, this.crates[i]!] as const));
    this.table = new Table(this.players, this.tools, this.space);
    this.referee = this.table.referee;
  }

  get time(): number {
    return this.steps * DT;
  }

  step(): void {
    if (this.steps % STEPS_PER_THOUGHT === 0) {
      for (const { body } of this.players) body.observe();
      this.tools.forEach((tool, i) => Object.assign(tool, flat(this.crates[i]!.translation())));
      this.table.turn();
      this.tools.forEach((tool, i) => {
        const body = this.crates[i]!;
        // La main du visiteur passe avant les verrous.
        if (this.hand?.held === body) tool.owner = null;
        body.lockTranslations(tool.owner !== null, true);
      });
    }
    if (this.steps % STEPS_PER_DECISION === 0) for (const { body } of this.players) body.legs.decide();
    this.hand?.update();
    this.world.step();
    this.steps++;
  }
}

const flat = ({ x, z }: { x: number; z: number }) => ({ x, z });

/** Part du temps de recherche où les cacheurs sont restés hors de vue. */
export function playMatch(rules: MatchRules, brains: Brains, legs: LegWeights): number {
  const match = new Match(rules, brains, legs);
  while (!match.referee.over) match.step();
  match.dispose();
  return match.referee.hiderScore();
}

const SKETCH_STEPS = 5;

/** La même partie, avec des pions. */
export function playSketch(
  { seed, team, seekerField }: MatchRules,
  brains: Brains,
  onTurn?: (table: Table<Pawn>, layout: Layout) => void,
): number {
  const rng = new Rng(seed);
  const layout = createLayout(rng, team);
  const tools = layout.tools.map((spec) => new Tool(spec));
  const players = gather(layout, brains, (place, role) => new Pawn(place, rng, role === 'seeker' ? seekerField : undefined));
  const pawns = players.map((p) => p.body);
  const table = new Table(players, tools, new BoxSpace(layout.walls, tools));
  while (!table.referee.over) {
    table.turn();
    onTurn?.(table, layout);
    for (let i = 0; i < SKETCH_STEPS; i++) {
      for (const pawn of pawns) pawn.step(1 / (STRATEGY_HZ * SKETCH_STEPS), layout.walls, tools, pawns);
    }
  }
  return table.referee.hiderScore();
}
