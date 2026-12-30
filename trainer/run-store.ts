/**
 * Un dossier par entraînement :
 *   runs/<nom>/run.json            réglages, date, origine
 *   runs/<nom>/journal.jsonl       une ligne par génération
 *   runs/<nom>/champions/          génomes archivés, un fichier par génération retenue
 *   runs/<nom>/checkpoints/        états complets, pour reprendre ou bifurquer
 */
import type { Odds } from '../sim/hide-and-seek.ts';
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import type { ProgramId } from '../evolution/lessons.ts';
import type { Role } from '../sim/hide-and-seek.ts';
import type { OptimizerState } from '../evolution/optimizer.ts';

export interface RunConfig {
  name: string;
  createdAt: string;
  /** Absent des tout premiers entraînements : c'était la marche. */
  program?: ProgramId;
  /** Espèce entraînée, pour le cache-cache. */
  role?: Role;
  /** Cache-cache : nombre de générations jouées avec des pions avant la vraie physique. */
  sketch?: number;
  /** Cache-cache : joueurs par équipe, au plus. */
  team?: number;
  optimizer: 'ga' | 'es';
  population: number;
  trials: number;
  seed: number;
  sizes: readonly number[];
  /** Entraînement et génération dont celui-ci est parti. */
  from?: { run: string; generation: number };
}

export interface JournalLine {
  generation: number;
  lesson: string;
  /** Nom complet de la leçon : plusieurs peuvent partager le même identifiant. */
  label?: string;
  mean: number;
  best: number;
  /** Notes du champion à l'examen fixe du programme, quand il l'a passé. */
  champion?: { score: number; success: number; fell: number; tracking: number };
  /** Cache-cache : note du champion contre celui d'en face, puis contre les anciens. */
  versus?: { now: number; old: number; won: number[] };
  /** Cache-cache : les règles d'équilibre du moment, par taille d'équipe. */
  odds?: Odds[];
}

export interface Checkpoint {
  generation: number;
  lesson: number;
  /** Cache-cache : le handicap de chaque taille d'équipe à la reprise. */
  handicaps?: number[];
  optimizer: OptimizerState;
}

const RUNS = 'runs';
const pad = (generation: number) => String(generation).padStart(6, '0');

export class RunStore {
  readonly dir: string;
  readonly config: RunConfig;

  private constructor(config: RunConfig) {
    this.config = config;
    this.dir = join(RUNS, config.name);
  }

  static exists(name: string): boolean {
    return existsSync(join(RUNS, name, 'run.json'));
  }

  static create(config: RunConfig): RunStore {
    if (RunStore.exists(config.name)) throw new Error(`L'entraînement « ${config.name} » existe déjà.`);
    const store = new RunStore(config);
    mkdirSync(join(store.dir, 'champions'), { recursive: true });
    mkdirSync(join(store.dir, 'checkpoints'), { recursive: true });
    write(join(store.dir, 'run.json'), JSON.stringify(config, null, 2));
    return store;
  }

  static open(name: string): RunStore {
    if (!RunStore.exists(name)) throw new Error(`Aucun entraînement « ${name} » dans ${RUNS}/.`);
    const config = JSON.parse(readFileSync(join(RUNS, name, 'run.json'), 'utf8')) as RunConfig;
    // Le dossier fait foi : une copie renommée ne doit pas rouvrir l'original.
    return new RunStore({ ...config, name });
  }

  log(line: JournalLine): void {
    appendFileSync(join(this.dir, 'journal.jsonl'), `${JSON.stringify(line)}\n`);
  }

  journal(): JournalLine[] {
    const path = join(this.dir, 'journal.jsonl');
    if (!existsSync(path)) return [];
    return readFileSync(path, 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((line) => JSON.parse(line) as JournalLine);
  }

  /** Après un arrêt brutal, oublie les lignes postérieures au point de reprise. */
  truncateJournal(generation: number): void {
    const kept = this.journal().filter((line) => line.generation < generation);
    write(join(this.dir, 'journal.jsonl'), kept.map((line) => `${JSON.stringify(line)}\n`).join(''));
  }

  saveChampion(generation: number, weights: Float32Array): void {
    write(join(this.dir, 'champions', `${pad(generation)}.f32`), bytes(weights));
  }

  champions(): { generation: number; weights: Float32Array }[] {
    const dir = join(this.dir, 'champions');
    return readdirSync(dir)
      .filter((f) => f.endsWith('.f32'))
      .sort()
      .map((f) => ({ generation: Number.parseInt(f, 10), weights: floats(readFileSync(join(dir, f))) }));
  }

  saveCheckpoint({ optimizer, ...rest }: Checkpoint): void {
    const arrays = Object.fromEntries(
      Object.entries(optimizer.arrays).map(([k, v]) => [k, bytes(v).toString('base64')]),
    );
    const json = JSON.stringify({ ...rest, optimizer: { ...optimizer, arrays } });
    write(join(this.dir, 'checkpoints', `${pad(rest.generation)}.json.gz`), gzipSync(json));
  }

  checkpointGenerations(): number[] {
    return readdirSync(join(this.dir, 'checkpoints'))
      .filter((f) => f.endsWith('.json.gz'))
      .map((f) => Number.parseInt(f, 10))
      .sort((a, b) => a - b);
  }

  /** Le dernier point de sauvegarde, ou le plus récent qui ne dépasse pas `atMost`. */
  loadCheckpoint(atMost = Infinity): Checkpoint {
    const generation = this.checkpointGenerations()
      .filter((g) => g <= atMost)
      .at(-1);
    if (generation === undefined) throw new Error('Aucun point de sauvegarde à cette génération.');
    const file = readFileSync(join(this.dir, 'checkpoints', `${pad(generation)}.json.gz`));
    const raw = JSON.parse(gunzipSync(file).toString()) as Checkpoint & {
      optimizer: { arrays: Record<string, string> };
    };
    const arrays = Object.fromEntries(
      Object.entries(raw.optimizer.arrays).map(([k, v]) => [k, floats(Buffer.from(v, 'base64'))]),
    );
    return { ...raw, optimizer: { ...raw.optimizer, arrays } };
  }
}

export function listRuns(): string[] {
  return existsSync(RUNS) ? readdirSync(RUNS).filter((name) => RunStore.exists(name)).sort() : [];
}

/** Écrit à côté puis renomme : une coupure de courant ne laisse jamais un fichier à moitié écrit. */
function write(path: string, data: string | Buffer): void {
  writeFileSync(`${path}.tmp`, data);
  renameSync(`${path}.tmp`, path);
}

const bytes = (a: Float32Array) => Buffer.from(a.buffer, a.byteOffset, a.byteLength);
const floats = (b: Buffer) => new Float32Array(new Uint8Array(b).buffer);
