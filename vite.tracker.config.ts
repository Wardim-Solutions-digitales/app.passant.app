import { defineConfig } from 'vite';

// The tracker is built on its own, as one classic script next to the dashboard.
export default defineConfig({
  publicDir: false,
  build: {
    outDir: 'dist/client',
    emptyOutDir: false,
    target: 'es2019',
    lib: { entry: 'src/tracker/index.ts', formats: ['iife'], name: 'passantTracker', fileName: () => 'p.js' },
  },
});
