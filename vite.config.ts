import { readdirSync, readFileSync } from 'node:fs';
import { build, type Plugin } from 'vite';
import { defineConfig } from 'vitest/config';

const target = 'firefox140';

/**
 * Builds the new tab page as one HTML file and one plain script. Every extra file, and loading the
 * script as a module, would delay the first draw.
 */
function newTabPage(): Plugin {
  return {
    name: 'new-tab-page',
    buildStart() {
      this.addWatchFile('index.html');
      for (const file of readdirSync('src', { recursive: true, encoding: 'utf8' })) if (/\.(ts|css)$/.test(file)) this.addWatchFile(`src/${file}`);
    },
    async generateBundle() {
      const result = await build({
        configFile: false,
        publicDir: false,
        logLevel: 'warn',
        base: './',
        // No assets folder, so addresses in the styles still work from inside the page.
        build: { target, write: false, assetsDir: '', assetsInlineLimit: 0, cssCodeSplit: false, rollupOptions: { input: 'src/ui/page.ts', output: { format: 'iife' } } },
      });
      if (Array.isArray(result) || !('output' in result)) throw new Error('Unexpected build result');
      let script = '';
      let styles = '';
      for (const file of result.output) {
        if (file.type === 'chunk') script = file.code;
        else if (file.fileName.endsWith('.css')) styles = String(file.source);
        else this.emitFile({ type: 'asset', fileName: file.fileName, source: file.source });
      }
      if (!script || !styles) throw new Error('The new tab page is missing its script or styles');
      const put = (html: string, slot: string, content: string) => {
        const found = new RegExp(`<!-- ${slot}: .*? -->`);
        if (!found.test(html)) throw new Error(`Nothing to put in ${slot}`);
        return html.replace(found, () => content);
      };
      // Runs of space are only there for people reading the source.
      let html = readFileSync('index.html', 'utf8').replace(/\n\s*/g, '\n');
      html = put(html, 'styles', `<style>${styles.trim()}</style>`);
      html = put(html, 'script', '<script src="./page.js"></script>');
      this.emitFile({ type: 'asset', fileName: 'page.js', source: script });
      this.emitFile({ type: 'asset', fileName: 'index.html', source: html });
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [newTabPage()],
  build: {
    target,
    modulePreload: false,
    assetsInlineLimit: 0,
    rollupOptions: {
      input: { background: 'background.html', sendPrompt: 'src/sendPrompt.ts' },
      // The manifest names this file, so it can't have a hash.
      output: { entryFileNames: (chunk) => (chunk.name === 'sendPrompt' ? 'sendPrompt.js' : 'assets/[name]-[hash].js') },
    },
  },
  test: { include: ['tests/**/*.test.ts'] },
});
