import { readdirSync, readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

it('sim/ n’importe que Rapier et ses propres fichiers', () => {
  for (const file of readdirSync('sim')) {
    const source = readFileSync(`sim/${file}`, 'utf8');
    for (const [, path] of source.matchAll(/(?:from|import\()\s*'([^']+)'/g)) {
      expect(path, file).toMatch(/^(\.\/|@dimforge\/rapier3d)/);
    }
  }
});
