import { defineConfig } from 'tsup';

export default defineConfig({
  entry: {
    index: 'src/index.ts',
    audit: 'src/cli/audit.ts',
  },
  format: ['esm'],
  target: 'node22',
  clean: true,
  // Le package partagé est compilé dans le bundle ; les autres dépendances restent externes
  // (installées en production par `pnpm deploy --prod`).
  noExternal: ['@casino/shared'],
});
