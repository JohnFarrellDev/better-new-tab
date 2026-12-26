import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  base: './',
  plugins: [react()],
  build: {
    target: 'firefox140',
    modulePreload: false,
    assetsInlineLimit: 0,
    rollupOptions: {
      input: { index: 'index.html', background: 'background.html', sendPrompt: 'src/sendPrompt.ts' },
      // The manifest names this file, so it can't have a hash.
      output: { entryFileNames: (chunk) => (chunk.name === 'sendPrompt' ? 'sendPrompt.js' : 'assets/[name]-[hash].js') },
    },
  },
  test: { include: ['tests/**/*.test.ts'] },
});
