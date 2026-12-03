import path from 'node:path';
import { defineConfig } from 'vitest/config';

/** Tests des modules purs du client (formats, sons, état local) : pas de navigateur nécessaire. */
export default defineConfig({
  resolve: { alias: { '@': path.join(__dirname, 'src') } },
  test: { include: ['src/**/*.test.ts'], passWithNoTests: true },
});
