import { mkdirSync, writeFileSync } from 'node:fs';
import type { DuelEpoch, PublishedDuel } from '../evolution/published-duel.ts';
import type { Role } from '../sim/hide-and-seek.ts';
import type { DuelPool } from './duel-pool.ts';
import { CHECK_SEED, ROLES } from './duel-session.ts';
import type { RunStore } from './run-store.ts';

const EPOCHS = 28;
const PANEL = 8;
const ARENAS = 4;

/** `count` éléments répartis du premier au dernier, serrés au début, quand tout change. */
export function spread<T>(items: readonly T[], count: number): T[] {
  if (items.length <= count) return [...items];
  const chosen = new Set<number>();
  for (let i = 0; i < count; i++) chosen.add(Math.round((items.length - 1) * (i / (count - 1)) ** 1.5));
  return [...chosen].map((i) => items[i]!);
}

/**
 * Copie les champions vers le site. Tous passent le même examen, en vraie physique : les mêmes
 * arènes, contre un panel d'adversaires de toutes les époques. Les courbes sont donc comparables.
 */
export async function publishDuel(stores: Record<Role, RunStore>, seekerField: number, pool: DuelPool): Promise<PublishedDuel> {
  const all = { hider: stores.hider.champions(), seeker: stores.seeker.champions() };
  const common = all.hider.flatMap((h) => {
    const s = all.seeker.find((c) => c.generation === h.generation);
    return s ? [{ generation: h.generation, hider: h.weights, seeker: s.weights }] : [];
  });
  const rules = { real: true, seekerField };
  const shown = spread(common, EPOCHS);
  const panel = Array.from({ length: PANEL }, (_, i) => common[Math.round(((common.length - 1) * i) / (PANEL - 1))]!);
  const scores = {} as Record<Role, number[]>;
  for (const role of ROLES) {
    const rivals: Role = role === 'hider' ? 'seeker' : 'hider';
    const fixtures = panel.flatMap((p, i) =>
      Array.from({ length: ARENAS }, (_, a) => ({ seed: CHECK_SEED + 5000 + i * ARENAS + a, team: (a % stores.hider.config.team!) + 1, opponent: p[rivals] })),
    );
    const results = await pool.evaluate(role, shown.map((c) => c[role]), fixtures, rules);
    scores[role] = results.map((r) => r.score);
  }
  const epochs = shown.map((c, i): DuelEpoch => {
    const champion = (role: Role) => ({
      score: Math.round(scores[role][i]! * 1000) / 1000,
      weights: Buffer.from(c[role].buffer, c[role].byteOffset, c[role].byteLength).toString('base64'),
    });
    return { generation: c.generation, hider: champion('hider'), seeker: champion('seeker') };
  });
  const { config } = stores.hider;
  const duel: PublishedDuel = {
    name: config.name.split('/')[0]!,
    createdAt: config.createdAt,
    sizes: [...config.sizes],
    realFrom: config.sketch!,
    seekerField,
    team: config.team!,
    epochs,
  };
  mkdirSync('web/public/training', { recursive: true });
  writeFileSync('web/public/training/duel.json', JSON.stringify(duel));
  return duel;
}
