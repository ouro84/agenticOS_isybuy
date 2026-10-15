// Config Vite du dashboard. Lancée depuis la racine : `vite --config web/vite.config.ts`.
import path from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const SERVER_ORIGIN = 'http://127.0.0.1:4680';
/** Origines du serveur de dev : les seules que le proxy réécrit. */
const DEV_ORIGINS = new Set(['http://127.0.0.1:5173', 'http://localhost:5173']);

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
    proxy: {
      '/api': {
        target: SERVER_ORIGIN,
        // changeOrigin réécrit Host (sinon la garde du serveur répond 403), pas Origin.
        changeOrigin: true,
        // La garde refuse `Origin: http://127.0.0.1:5173` sur les POST/DELETE. On ne réécrit que
        // l'origine du serveur de dev : tout autre Origin passe tel quel et reste refusé.
        configure: (proxy) => {
          proxy.on('proxyReq', (proxyReq, req) => {
            const origin = req.headers.origin;
            if (typeof origin === 'string' && DEV_ORIGINS.has(origin)) {
              proxyReq.setHeader('Origin', SERVER_ORIGIN);
            }
          });
        },
      },
    },
  },
});
