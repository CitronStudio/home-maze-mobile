import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  server: { port: 5181, host: true, open: false },
  build: { target: 'es2022', chunkSizeWarningLimit: 1200 },
  test: { include: ['tests/**/*.test.ts'] },
} as never);
