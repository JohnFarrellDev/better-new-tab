import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  base: './',
  plugins: [react()],
  build: {
    target: 'firefox140',
    modulePreload: false,
    assetsInlineLimit: 0,
    rollupOptions: { input: ['index.html', 'background.html'] },
  },
  test: { include: ['tests/**/*.test.ts'] },
});
