import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

const { PORT = '4000' } = loadEnv('', '..', '');
const local = (file: string) => fileURLToPath(new URL(`./src/local/${file}`, import.meta.url));

/** Makes the database copy that the build without a server starts from. See src/local/snapshot.js. */
const databaseCopy: Plugin = {
  name: 'database-copy',
  resolveId: (id) => (id === 'virtual:database' ? `\0${id}` : undefined),
  async load(id) {
    if (id !== '\0virtual:database') return;
    if (this.meta.watchMode) return 'export default null';
    const { snapshot } = await import(new URL('./src/local/snapshot.js', import.meta.url).href);
    const ref = this.emitFile({ type: 'asset', name: 'database.bin', source: await snapshot() });
    return `export default import.meta.ROLLUP_FILE_URL_${ref}`;
  },
};

/** Asks for the main font together with the page, so that the text does not change its look after it appears. */
const fontFirst: Plugin = {
  name: 'font-first',
  transformIndexHtml: {
    order: 'post',
    handler: (_, { bundle }) => Object.keys(bundle ?? {}).filter((f) => /mona-sans-latin-wdth-normal.*\.woff2$/.test(f))
      .map((f) => ({ tag: 'link', attrs: { rel: 'preload', as: 'font', type: 'font/woff2', href: `/${f}`, crossorigin: true }, injectTo: 'head' as const })),
  },
};

export default defineConfig(({ mode }) => {
  // "static" is the Netlify build: the server code runs in the page. See src/local/README.md.
  const inPage = mode === 'static';
  return {
    plugins: [react(), fontFirst, databaseCopy],
    resolve: {
      alias: inPage ? [
        { find: '#backend', replacement: local('lazy.js') },
        { find: /^express$/, replacement: local('express.js') },
        { find: /^node:(fs|path|url|util|crypto)$/, replacement: local('node.js') },
        { find: /^(pg|@anthropic-ai\/sdk|@anthropic-ai\/sdk\/helpers\/beta\/zod)$/, replacement: local('node.js') },
        { find: /^pdfkit$/, replacement: join(dirname(createRequire(import.meta.url).resolve('pdfkit')), 'pdfkit.standalone.js') },
      ] : [{ find: '#backend', replacement: local('none.js') }],
    },
    build: { outDir: inPage ? 'dist-static' : 'dist', chunkSizeWarningLimit: 5000 },
    server: { port: 5173, proxy: { '/api': `http://localhost:${PORT}` }, fs: { allow: ['..'] } },
  };
});
