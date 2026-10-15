// Garde du serveur local : Host et Origin attendus, en-tête X-AgenticOS sur toute écriture (AC-1).
// Ferme le DNS rebinding et les requêtes forgées par une page tierce ouverte dans le navigateur.

import type { MiddlewareHandler } from 'hono';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/** `getPort` est lu à chaque requête : avec `--port 0`, seul le port réellement ouvert compte. */
export function createGuard(getPort: () => number): MiddlewareHandler {
  return async (c, next) => {
    const port = getPort();
    const hosts = [`127.0.0.1:${port}`, `localhost:${port}`];
    const host = c.req.header('host')?.toLowerCase();
    if (host === undefined || !hosts.includes(host)) return c.text('hôte refusé', 403);

    if (!SAFE_METHODS.has(c.req.method)) {
      const origin = c.req.header('origin')?.toLowerCase();
      const marked = c.req.header('x-agenticos') === '1';
      if (!marked || (origin !== undefined && !hosts.some((allowed) => origin === `http://${allowed}`))) {
        return c.text('requête refusée', 403);
      }
    }
    await next();
  };
}
