import { rmSync } from 'node:fs';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { DuelPool } from '../trainer/duel-pool.ts';
import { DuelSession, ROLES } from '../trainer/duel-session.ts';
import { spread } from '../trainer/publish-duel.ts';

const names = ['test-duel-a', 'test-duel-b'];
const clean = () => names.forEach((n) => rmSync(`runs/${n}`, { recursive: true, force: true }));
beforeAll(clean);
afterAll(clean);

it("s'arrêter puis reprendre donne exactement la même co-évolution", async () => {
  const pool = new DuelPool(2);
  // Trois générations de brouillon, puis la vraie physique.
  const config = (name: string) => ({ name, population: 4, matches: 2, seed: 3, sketch: 3, team: 2 });
  const straight = new DuelSession(config(names[0]!), pool);
  for (let i = 0; i < 4; i++) await straight.advance();

  let halting = new DuelSession(config(names[1]!), pool);
  for (let i = 0; i < 2; i++) await halting.advance();
  halting.save();
  await halting.advance(); // perdue : l'ordinateur s'éteint avant la sauvegarde
  halting = new DuelSession(config(names[1]!), pool);
  expect(halting.generation).toBe(2);
  for (let i = 0; i < 2; i++) await halting.advance();

  straight.save();
  halting.save();
  for (const role of ROLES) {
    expect(halting.stores[role].loadCheckpoint()).toEqual(straight.stores[role].loadCheckpoint());
    expect(halting.stores[role].journal()).toEqual(straight.stores[role].journal());
  }
  await pool.close();
}, 60_000);

it('la frise garde la première et la dernière époque', () => {
  const all = Array.from({ length: 90 }, (_, i) => i);
  const few = spread(all, 28);
  expect(few[0]).toBe(0);
  expect(few.at(-1)).toBe(89);
  expect(few.length).toBeGreaterThan(24);
  expect(new Set(few).size).toBe(few.length);
  expect(spread([1, 2], 28)).toEqual([1, 2]);
});
