import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

const { PORT = '4000' } = loadEnv('', '..', '');

export default defineConfig({
  plugins: [react()],
  server: { port: 5173, proxy: { '/api': `http://localhost:${PORT}` }, fs: { allow: ['..'] } },
});
