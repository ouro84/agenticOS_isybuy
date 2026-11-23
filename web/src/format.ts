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
  A_REPONDRE: 'À répondre',
  INCONNU: 'Inconnu',
  EN_COURS: 'En cours',
  ECHEC: 'Échec',
  TIMEOUT: 'Délai dépassé',
  ARRETE: 'Arrêté',
};

export const statusLabel = (status: string): string =>
  (STATUS_LABELS as Record<string, string>)[status] ?? status;

/** Texte comparable : sans accents ni casse, soulignés et ponctuation finale ramenés à rien. */
const comparable = (text: string): string =>
  text
    .normalize('NFD')
    .replace(/\p{M}+/gu, '')
    .replace(/_/g, ' ')
    .replace(/[\s.!…]+$/u, '')
    .trim()
    .toLowerCase();

/** Vrai si la cause ne fait que répéter le statut (« à valider » sur un run À valider) : la plaque le dit déjà. */
export const causeEchoesStatus = (cause: string, status: string): boolean => {
  const said = comparable(cause);
  return said === comparable(statusLabel(status)) || said === comparable(status);
};

/** Intitulé d'un run non final : « En file » tant qu'il attend une place, « En cours » sinon. */
export const QUEUED_LABEL = 'En file';

/** « n° 2 » : rang dans la file, avec une espace insécable pour ne pas couper après « n° ». */
export const formatRank = (position: number): string => `n°${NBSP}${position}`;

/** Lit une durée de jeton CSS en millisecondes (« 4000ms », « 4s ») ; `fallback` si illisible. */
export function tokenMs(token: string, fallback: number): number {
  const raw = getComputedStyle(document.documentElement).getPropertyValue(token).trim();
  const value = Number.parseFloat(raw);
  if (!Number.isFinite(value)) return fallback;
  return raw.endsWith('ms') ? value : raw.endsWith('s') ? value * 1000 : fallback;
}

/** Intitulés des groupes de la boîte ; l'ordre et l'appartenance viennent du serveur (champ `group`). */
export const GROUP_LABELS: Record<InboxGroup, string> = {
  'a-repondre': 'À répondre',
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

const clock = new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });

/** « 07:36:12 » ; « — » si la date est absente ou illisible. */
export function formatClock(iso: string | null | undefined): string {
  if (!iso) return '—';
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? '—' : clock.format(date);
}

const sizeNumber = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1 });

/** « 820 o », « 2,3 Ko », « 1,9 Mo » */
export function formatBytes(bytes: number | undefined): string | null {
  if (bytes === undefined || !Number.isFinite(bytes) || bytes < 0) return null;
  if (bytes < 1000) return `${Math.round(bytes)}${NBSP}o`;
  if (bytes < 1_000_000) return `${sizeNumber.format(bytes / 1000)}${NBSP}Ko`;
  return `${sizeNumber.format(bytes / 1_000_000)}${NBSP}Mo`;
}

/** Durée d'animation (ms → s) lue sur les jetons CSS, pour `motion`. */
export function motionSeconds(token: string): number {
  const raw = getComputedStyle(document.documentElement).getPropertyValue(token).trim();
  const ms = Number.parseFloat(raw);
  return Number.isFinite(ms) ? ms / 1000 : 0.15;
}

const weekday = new Intl.DateTimeFormat('fr-FR', { weekday: 'long' });
const shortDay = new Intl.DateTimeFormat('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' });

/** « 12 h 45 », heure locale. */
function hourLabel(date: Date): string {
  return `${date.getHours()}${NBSP}h${NBSP}${String(date.getMinutes()).padStart(2, '0')}`;
}

const dayIndex = (date: Date): number => Math.round(new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime() / 86_400_000);

/**
 * Date d'un passage planifié, relative quand elle est proche, absolue sinon :
 * « dans 20 min », « il y a 5 min », « aujourd'hui 12 h 45 », « demain 12 h 45 », « hier 12 h 45 »,
 * « jeudi 12 h 45 » (6 jours à venir), « lun. 24 nov. 12 h 45 » au-delà. `now` injectable (tests).
 */
export function formatWhen(iso: string | null | undefined, now: number = Date.now()): string {
  const time = iso ? Date.parse(iso) : Number.NaN;
  if (Number.isNaN(time)) return '—';
  const date = new Date(time);
  const minutes = Math.round((time - now) / 60_000);
  if (minutes >= 0 && minutes < 60) return minutes === 0 ? 'maintenant' : `dans${NBSP}${minutes}${NBSP}min`;
  if (minutes < 0 && minutes > -60) return `il y a${NBSP}${-minutes}${NBSP}min`;
  const days = dayIndex(date) - dayIndex(new Date(now));
  const hour = hourLabel(date);
  if (days === 0) return `aujourd’hui ${hour}`;
  if (days === 1) return `demain ${hour}`;
  if (days === -1) return `hier ${hour}`;
  if (days > 1 && days < 7) return `${weekday.format(date)} ${hour}`;
  return `${shortDay.format(date)} ${hour}`;
}

/** « à l'instant », « il y a 12 min », « il y a 3 h », « il y a 2 j » ; `now` injectable pour l'affichage vivant. */
export function formatAgo(iso: string | null | undefined, now: number = Date.now()): string {
  const time = iso ? Date.parse(iso) : Number.NaN;
  if (Number.isNaN(time)) return '—';
  const minutes = Math.max(0, Math.round((now - time) / 60_000));
  if (minutes < 1) return 'à l’instant';
  if (minutes < 60) return `il y a${NBSP}${minutes}${NBSP}min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return `il y a${NBSP}${hours}${NBSP}h`;
  return `il y a${NBSP}${Math.floor(hours / 24)}${NBSP}j`;
}
