import { svelte } from '@sveltejs/vite-plugin-svelte';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  root: 'web',
  // Chemins relatifs : le site marche aussi bien sous /Genetic/ (GitHub Pages) qu'à la racine.
  base: './',
  plugins: [svelte()],
  build: { outDir: '../dist', emptyOutDir: true, target: 'es2023', chunkSizeWarningLimit: 5000 },
  test: { root: '.', include: ['tests/**/*.test.ts'] },
});
