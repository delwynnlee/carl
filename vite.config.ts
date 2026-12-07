import { defineConfig } from 'vite';

// Relative base so the production bundle can be served from any path.
export default defineConfig({
  base: './',
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 900,
  },
});
