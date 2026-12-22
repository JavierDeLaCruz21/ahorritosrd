import { defineConfig } from 'tsup';

export default defineConfig({
  entry: ['src/index.ts'],
  format: ['esm'],
  platform: 'node',
  target: 'node22',
  clean: true,
  sourcemap: true,
  // Compartimos el motor 50/30/20 dentro del bundle; el resto de dependencias quedan externas.
  noExternal: ['@ahorritosrd/shared'],
});
