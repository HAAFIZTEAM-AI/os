import { defineConfig } from 'vitest/config';
import path from 'node:path';

export default defineConfig({
  resolve: {
    alias: {
      '@': path.resolve(__dirname, 'src'),
      // Vite cannot resolve the experimental node:sqlite builtin; route it to a shim.
      'node:sqlite': path.resolve(__dirname, 'tests/node-sqlite-shim.ts'),
    },
  },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
  },
});
