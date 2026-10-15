// Config Vite du dashboard. Lancée depuis la racine : `vite --config web/vite.config.ts`.
import path from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  root: import.meta.dirname,
  base: '/',
  plugins: [react()],
  build: {
    outDir: path.resolve(import.meta.dirname, '../dist'),
    emptyOutDir: true,
  },
  server: {
    host: '127.0.0.1',
    // changeOrigin : sans lui, Vite transmet Host: 127.0.0.1:5173 et la garde du serveur répond 403.
    proxy: { '/api': { target: 'http://127.0.0.1:4680', changeOrigin: true } },
  },
});
