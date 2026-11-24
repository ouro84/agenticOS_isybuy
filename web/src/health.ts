// Erreurs de /api/health telles que le bandeau des problèmes du serveur les affiche (issue #21).
import type { HealthError } from './api.ts';

/** Source d'une erreur de /api/health, d'après le préfixe de son id. */
export function healthSource(id: string): string {
  if (id === 'claude') return 'Claude Code';
  if (id.startsWith('planificateur')) return 'Planificateur';
  if (id === 'config' || id.startsWith('config:')) return 'Configuration';
  if (id.startsWith('persona')) return 'iZy · persona.yaml';
  if (id === 'journal') return 'Journal hérité';
  if (id.startsWith('launch:')) return 'Lancement';
  if (id.startsWith('marks:') || id.startsWith('state:')) return 'Marques de lecture';
  if (id.startsWith('search:')) return 'Recherche';
  if (id.startsWith('events:')) return 'Flux en direct';
  return 'Index des runs';
}

/** Message sans la commande de réparation qu'il répète (« … Pour réparer : npm … ») quand `fix` la donne à part. */
export function healthMessage(error: HealthError): string {
  if (!error.fix) return error.message;
  const cut = error.message.lastIndexOf(' Pour réparer : ');
  return cut > 0 ? error.message.slice(0, cut) : error.message;
}
