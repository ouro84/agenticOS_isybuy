// Mise en forme des dates, durées et coûts en français.
import type { InboxGroup, RunStatus } from './api.ts';

const NBSP = ' ';

const dateParts = new Intl.DateTimeFormat('fr-FR', {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

/** « mer. 15 oct. 07:36 » */
export function formatDate(iso: string | null): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  const parts = Object.fromEntries(dateParts.formatToParts(date).map((p) => [p.type, p.value]));
  return `${parts.weekday} ${parts.day} ${parts.month} ${parts.hour}:${parts.minute}`;
}

/** « 7 min 03 s », « 42 s », « 1 h 02 min » */
export function formatDuration(ms: number | null): string {
  if (ms === null || !Number.isFinite(ms) || ms < 0) return '—';
  const total = Math.round(ms / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const two = (n: number): string => String(n).padStart(2, '0');
  if (h > 0) return `${h}${NBSP}h${NBSP}${two(m)}${NBSP}min`;
  if (m > 0) return `${m}${NBSP}min${NBSP}${two(s)}${NBSP}s`;
  return `${s}${NBSP}s`;
}

const money = new Intl.NumberFormat('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** « 3,99 $ » */
export function formatCost(usd: number | null): string | null {
  if (usd === null || !Number.isFinite(usd)) return null;
  return `${money.format(usd)}${NBSP}$`;
}

export const STATUS_LABELS: Record<RunStatus, string> = {
  OK: 'OK',
  PARTIEL: 'Partiel',
  PANNE: 'Panne',
  A_VALIDER: 'À valider',
  INCONNU: 'Inconnu',
  EN_COURS: 'En cours',
  ECHEC: 'Échec',
  TIMEOUT: 'Délai dépassé',
  ARRETE: 'Arrêté',
};

export const statusLabel = (status: string): string =>
  (STATUS_LABELS as Record<string, string>)[status] ?? status;

/** Intitulés des groupes de la boîte ; l'ordre et l'appartenance viennent du serveur (champ `group`). */
export const GROUP_LABELS: Record<InboxGroup, string> = {
  'a-valider': 'À valider',
  echecs: 'En échec',
  partiels: 'Partiels',
  ok: 'OK',
};

export const groupLabel = (group: string): string => (GROUP_LABELS as Record<string, string>)[group] ?? group;

/** « 1 run », « 3 runs » (zéro et un au singulier, comme en français). */
export const plural = (n: number, one: string, many: string): string => `${n}${NBSP}${n > 1 ? many : one}`;

export function runnerLabel(runner: string | null): string {
  switch (runner) {
    case 'claude':
      return 'Claude';
    case 'script':
      return 'Script';
    case 'cloud-trigger':
      return 'Déclencheur cloud';
    default:
      return '—';
  }
}

/** Valeur de frontmatter affichable. */
export function formatValue(value: unknown): string {
  if (value === null || value === undefined) return '—';
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return JSON.stringify(value);
}

/** Durée d'animation (ms → s) lue sur les jetons CSS, pour `motion`. */
export function motionSeconds(token: string): number {
  const raw = getComputedStyle(document.documentElement).getPropertyValue(token).trim();
  const ms = Number.parseFloat(raw);
  return Number.isFinite(ms) ? ms / 1000 : 0.15;
}
