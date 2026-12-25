import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

const { PORT = '4000' } = loadEnv('', '..', '');
const local = (file: string) => fileURLToPath(new URL(`./src/local/${file}`, import.meta.url));

export default defineConfig(({ mode }) => {
  // "static" is the Netlify build: the server code runs in the page. See src/local/README.md.
  const inPage = mode === 'static';
  return {
    plugins: [react()],
    resolve: {
      alias: inPage ? [
        { find: '#backend', replacement: local('index.js') },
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
