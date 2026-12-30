import { Network } from '../evolution/network.ts';
import { EvolutionStrategy, restoreOptimizer, type Optimizer } from '../evolution/optimizer.ts';
import { STRATEGY_SIZES } from '../evolution/strategist.ts';
import { HANDICAP, oddsAt, type Odds, type Role } from '../sim/hide-and-seek.ts';
import { Rng } from '../sim/rng.ts';
import { tally, type DuelPool } from './duel-pool.ts';
import type { Fixture } from './duel-worker.ts';
import { RunStore, type JournalLine, type RunConfig } from './run-store.ts';

export const ROLES = ['hider', 'seeker'] as const satisfies readonly Role[];
const other = (role: Role): Role => (role === 'hider' ? 'seeker' : 'hider');
/** Au brouillon, les parties ne coûtent presque rien : on en joue plus, pour des notes plus sûres. */
const SKETCH_MATCHES = 2;
/** Des essais audacieux : le geste de la barricade se découvre bien plus vite. */
const SIGMA = 0.1;
const RATE = 0.03;
const CHECK_EVERY = 25;
const CHECK_MATCHES = 48;
/** Correction du handicap, par génération, si un camp gagnait tout. */
const BALANCE = 0.06;
/** Graines réservées au contrôle, jamais vues à l'entraînement. */
export const CHECK_SEED = 1_500_000_000;

export interface DuelConfig {
  name: string;
  population: number;
  matches: number;
  seed: number;
  sketch: number;
  /** Joueurs par équipe, au plus : à 2, on alterne un contre un et deux contre deux. */
  team: number;
}

export interface DuelLine {
  generation: number;
  real: boolean;
  hider: JournalLine;
  seeker: JournalLine;
}

export const isDuelArchived = (generation: number) =>
  generation <= 5 || (generation <= 100 ? generation % 10 === 0 : generation % 25 === 0);

const mean = (xs: ArrayLike<number>) => Array.from(xs).reduce((a, b) => a + b, 0) / xs.length;

/**
 * La co-évolution : à chaque génération, chaque espèce progresse contre le champion actuel de
 * l'autre et contre son panthéon, les anciens champions. Sans eux, les espèces tourneraient en
 * rond en oubliant de vieilles parades.
 */
export class DuelSession {
  generation: number;
  /** Un par taille d'équipe : chacun suit l'équilibre des victoires. */
  private handicaps: number[];
  readonly stores: Record<Role, RunStore>;
  private readonly optimizers: Record<Role, Optimizer>;
  private readonly pantheon: Record<Role, { generation: number; weights: Float32Array }[]>;
  private readonly pool: DuelPool;

  constructor(config: DuelConfig, pool: DuelPool) {
    this.pool = pool;
    const both = <T>(make: (role: Role) => T): Record<Role, T> => ({ hider: make('hider'), seeker: make('seeker') });
    this.stores = both((role) => openOrCreate(config, role));
    this.handicaps = Array.from({ length: this.config.team! }, () => HANDICAP.start);
    // Une coupure entre les deux sauvegardes laisse une espèce en avance : on repart du point commun.
    this.generation = Math.min(...ROLES.map((r) => this.stores[r].checkpointGenerations().at(-1) ?? 0));
    this.optimizers = both((role) => {
      const store = this.stores[role];
      if (store.checkpointGenerations().length > 0) {
        store.truncateJournal(this.generation);
        const point = store.loadCheckpoint(this.generation);
        this.handicaps = point.handicaps ?? this.handicaps;
        return restoreOptimizer(point.optimizer);
      }
      const { population, seed } = store.config;
      return EvolutionStrategy.create((rng) => Network.randomWeights(STRATEGY_SIZES, rng), {
        population,
        seed: seed * 2 + (role === 'hider' ? 0 : 1),
        sigma: SIGMA,
        rate: RATE,
      });
    });
    this.pantheon = both((role) => this.stores[role].champions().filter((c) => c.generation < this.generation));
  }

  get odds(): Odds[] {
    return this.handicaps.map(oddsAt);
  }

  get config(): RunConfig {
    return this.stores.hider.config;
  }

  async advance(): Promise<DuelLine> {
    const { generation, config, pool } = this;
    const real = generation >= config.sketch!;
    const champions = { hider: this.optimizers.hider.champion(), seeker: this.optimizers.seeker.champion() };
    if (isDuelArchived(generation)) {
      for (const role of ROLES) {
        const weights = champions[role].slice();
        this.stores[role].saveChampion(generation, weights);
        this.pantheon[role].push({ generation, weights });
      }
    }

    const { odds } = this;
    const rules = { real, odds };
    /** Pour chaque taille d'équipe, part des parties gagnées par les cacheurs. */
    const hiderShare = this.handicaps.map(() => 0);
    const line = {} as Record<Role, JournalLine>;
    const populations = { hider: this.optimizers.hider.ask(), seeker: this.optimizers.seeker.ask() };
    for (const role of ROLES) {
      const rivals = other(role);
      const results = await pool.evaluate(role, populations[role], this.draw(role, champions[rivals], real), rules);
      const scores = results.map((r) => r.score);
      tally(results).forEach(({ won, played }, i) => {
        hiderShare[i]! += (played ? (role === 'hider' ? won : played - won) / played : 0.5) / 2;
      });
      this.optimizers[role].tell(scores);
      const label = real ? 'Vraie physique' : 'Brouillon';
      line[role] = { generation, lesson: real ? 'real' : 'sketch', label, mean: mean(scores), best: Math.max(...scores), odds };
    }
    if (generation % CHECK_EVERY === 0) {
      const count = real ? CHECK_MATCHES : 4 * CHECK_MATCHES;
      for (const role of ROLES) {
        const past = this.pantheon[other(role)];
        const now = Array.from({ length: count }, (_, i) => ({ seed: CHECK_SEED + i, team: (i % this.config.team!) + 1, opponent: champions[other(role)] }));
        const old = now.map((f, i) => ({ ...f, opponent: past[Math.floor((i * past.length) / count)]!.weights }));
        const { score, record } = await pool.examine(role, champions[role], now, rules);
        line[role].versus = { now: score, won: record.map((r) => r.won / r.played), old: (await pool.examine(role, champions[role], old, rules)).score };
      }
    }
    for (const role of ROLES) this.stores[role].log(line[role]);
    this.handicaps = this.handicaps.map((h, i) => Math.max(0, Math.min(HANDICAP.max, h + BALANCE * (hiderShare[i]! - 0.5))));
    this.generation++;
    return { generation, real, ...line };
  }

  save(final = false): void {
    for (const role of ROLES) {
      const optimizer = this.optimizers[role];
      if (final) this.stores[role].saveChampion(this.generation, optimizer.champion());
      this.stores[role].saveCheckpoint({ generation: this.generation, lesson: 0, handicaps: this.handicaps, optimizer: optimizer.state() });
    }
  }

  /** Moitié contre le champion d'en face, moitié contre des anciens. Tout est tiré de la graine. */
  private draw(role: Role, champion: Float32Array, real: boolean): Fixture[] {
    const { generation } = this;
    const { seed, trials } = this.config;
    const rng = new Rng((seed * 1_000_003 + generation * 2 + (role === 'hider' ? 0 : 1)) | 0);
    const past = this.pantheon[other(role)];
    return Array.from({ length: real ? trials : SKETCH_MATCHES * trials }, (_, i) => ({
      seed: Math.floor(rng.next() * CHECK_SEED),
      team: (Math.floor(i / 2) % this.config.team!) + 1,
      opponent: i % 2 === 0 ? champion : past[Math.floor(rng.next() * past.length)]!.weights,
    }));
  }
}

function openOrCreate({ name, population, matches, seed, sketch, team }: DuelConfig, role: Role): RunStore {
  const path = `${name}/${role}`;
  if (RunStore.exists(path)) return RunStore.open(path);
  return RunStore.create({
    name: path,
    createdAt: new Date().toISOString(),
    role,
    sketch,
    team,
    optimizer: 'es',
    population,
    trials: matches,
    seed,
    sizes: STRATEGY_SIZES,
  });
}
