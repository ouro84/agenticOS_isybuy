// Config Vite du dashboard. Lancée depuis la racine : `vite --config web/vite.config.ts`.
import path from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { loadConfig } from '../src/config.ts';

// Port du serveur : `port` de la configuration par utilisateur (ADR-0026), 4680 sans fichier.
const SERVER_ORIGIN = `http://127.0.0.1:${loadConfig().values.port}`;
/** Origines du serveur de dev : les seules que le proxy réécrit. */
const DEV_ORIGINS = new Set(['http://127.0.0.1:5173', 'http://localhost:5173']);

export default defineConfig({
  root: import.meta.dirname,
  base: '/',
  plugins: [react()],
  build: {
    outDir: path.resolve(import.meta.dirname, '../dist'),
    emptyOutDir: true,
    rolldownOptions: {
      output: {
        // Bibliothèques stables dans leurs propres morceaux : React et Motion changent rarement, le cache du navigateur
        // les garde d'un build à l'autre. Le rendu Markdown du CR n'est pas listé : il se charge à la demande
        // (import dynamique dans RunDetailView) et forme son morceau tout seul.
        codeSplitting: {
          groups: [
            { name: 'react', test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/ },
            { name: 'motion', test: /node_modules[\\/](motion|motion-dom|motion-utils|framer-motion)[\\/]/ },
          ],
        },
      },
    },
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
          // Serveur arrêté : le proxy répondrait 500 ; 502 dit « injoignable » comme le fera la passerelle en production.
          proxy.on('error', (_err, _req, res) => {
            if ('writeHead' in res && !res.headersSent) res.writeHead(502, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: 'Serveur injoignable' }));
          });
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
