import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  build: { outDir: 'dist/client' },
  // `npm run dev:ui` serves the dashboard with hot reload against `npm run dev`.
  server: { proxy: { '/api': 'http://localhost:8787' } },
});
