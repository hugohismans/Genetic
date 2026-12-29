import { buildWalls, createLayout, type Layout } from '../sim/arena.ts';
import type { Biped } from '../sim/biped.ts';
import { Referee } from '../sim/hide-and-seek.ts';
import type { RigidBody, World } from '../sim/rapier.ts';
import { Rng } from '../sim/rng.ts';
import { Scene } from '../sim/scene.ts';
import { createWorld, DT, STEP_HZ, STEPS_PER_DECISION } from '../sim/simulation.ts';
import { BoxSpace, PhysicsSpace, type Space } from '../sim/vision.ts';
import { Creature, type LegWeights } from './creature.ts';
import { Pawn } from './sketch.ts';
import { STRATEGY_HZ, Strategist, type Body } from './strategist.ts';
import type { Command } from './walker.ts';

/** Murs intérieurs, tirés entre ces deux bornes. */
const INNER_WALLS = [5, 8] as const;
const STEPS_PER_THOUGHT = STEP_HZ / STRATEGY_HZ;

export interface Brains {
  hider: Float32Array;
  seeker: Float32Array;
}

/** Le cacheur gagne s'il est resté invisible au moins la moitié du temps. */
export const hiderWins = (hidden: number) => hidden >= 0.5;

export interface MatchResult {
  /** Part du temps de recherche où le cacheur est resté hors de vue. */
  hider: number;
  /** Temps passé à terre par chacun, de 0 à 1. */
  hiderDown: number;
  seekerDown: number;
}

function drawLayout(rng: Rng): Layout {
  const [min, max] = INNER_WALLS;
  return createLayout(rng, min + Math.floor(rng.next() * (max - min + 1)));
}

/** Un tour de jeu : l'arbitre regarde, puis chacun décide. */
function takeTurn(
  referee: Referee,
  minds: { hider: Strategist; seeker: Strategist },
  hider: Body & { command: Command },
  seeker: Body & { command: Command },
  space: Space,
): void {
  referee.update(hider, seeker, 1 / STRATEGY_HZ);
  const { time, preparing } = referee;
  minds.hider.decide(hider.command, hider, seeker, space, time, false);
  minds.seeker.decide(seeker.command, seeker, hider, space, time, preparing);
}

/** La vraie partie : deux corps physiques dans une arène. La même pour l'entraînement et le site. */
export class Match extends Scene {
  readonly world: World;
  readonly layout: Layout;
  readonly hider: Creature;
  readonly seeker: Creature;
  readonly bipeds: readonly Biped[];
  readonly crates: readonly RigidBody[] = [];
  readonly minds: { hider: Strategist; seeker: Strategist };
  readonly referee: Referee;
  readonly space: Space;
  steps = 0;
  protected override readonly reachThrough = true;

  constructor(seed: number, brains: Brains, legs: LegWeights, seekerField: number) {
    super();
    this.layout = drawLayout(new Rng(seed));
    this.world = createWorld(true);
    buildWalls(this.world, this.layout.walls);
    // Sans un premier pas, les rayons de vision ne verraient pas encore les murs.
    this.world.step();
    this.hider = new Creature(this.world, this.layout.hider, legs);
    this.seeker = new Creature(this.world, this.layout.seeker, legs, seekerField);
    this.bipeds = [this.hider.biped, this.seeker.biped];
    this.minds = { hider: new Strategist(brains.hider, 'hider'), seeker: new Strategist(brains.seeker, 'seeker') };
    this.space = new PhysicsSpace(this.world);
    this.referee = new Referee(this.space);
  }

  get time(): number {
    return this.steps * DT;
  }

  step(): void {
    if (this.steps % STEPS_PER_THOUGHT === 0) {
      this.hider.observe();
      this.seeker.observe();
      takeTurn(this.referee, this.minds, this.hider, this.seeker, this.space);
    }
    if (this.steps % STEPS_PER_DECISION === 0) {
      this.hider.legs.decide();
      this.seeker.legs.decide();
    }
    this.hand?.update();
    this.world.step();
    this.steps++;
  }
}

export function playMatch(seed: number, brains: Brains, legs: LegWeights, seekerField: number): MatchResult {
  const match = new Match(seed, brains, legs, seekerField);
  let hiderDown = 0;
  let seekerDown = 0;
  while (!match.referee.over) {
    match.step();
    if (match.hider.fallen) hiderDown++;
    if (match.seeker.fallen) seekerDown++;
  }
  const { steps } = match;
  match.dispose();
  return { hider: match.referee.hiderScore(), hiderDown: hiderDown / steps, seekerDown: seekerDown / steps };
}

const SKETCH_STEPS = 5;

/** La même partie, avec des pions. */
export function playSketch(
  seed: number,
  brains: Brains,
  seekerField: number,
  onTurn?: (referee: Referee, hider: Pawn, seeker: Pawn, layout: Layout) => void,
): MatchResult {
  const rng = new Rng(seed);
  const layout = drawLayout(rng);
  const space = new BoxSpace(layout.walls);
  const hider = new Pawn(layout.hider, rng);
  const seeker = new Pawn(layout.seeker, rng, seekerField);
  const minds = { hider: new Strategist(brains.hider, 'hider'), seeker: new Strategist(brains.seeker, 'seeker') };
  const referee = new Referee(space);
  let turns = 0;
  let hiderDown = 0;
  let seekerDown = 0;
  while (!referee.over) {
    takeTurn(referee, minds, hider, seeker, space);
    onTurn?.(referee, hider, seeker, layout);
    for (let i = 0; i < SKETCH_STEPS; i++) {
      hider.step(1 / (STRATEGY_HZ * SKETCH_STEPS), layout.walls, seeker);
      seeker.step(1 / (STRATEGY_HZ * SKETCH_STEPS), layout.walls, hider);
    }
    turns++;
    if (hider.fallen) hiderDown++;
    if (seeker.fallen) seekerDown++;
  }
  return { hider: referee.hiderScore(), hiderDown: hiderDown / turns, seekerDown: seekerDown / turns };
}
