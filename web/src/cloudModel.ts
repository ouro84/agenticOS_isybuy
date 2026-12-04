// Runs cloud rapatriés (#7, ADR-0056, maquette docs/design/cloud-7/maquette.html) : textes de la marque « Cloud », du bouton
// « Rapatrier » et du bloc « Routine cloud ». Logique pure, sans React : testée sous node (test/cloud-web.test.ts).

import { formatWhen, plural } from './format.ts';
import type { RetrievalView, RunCloudView } from './api.ts';

const NBSP = ' ';

/** « 7 h 30 », heure locale (même forme que formatWhen). */
export function hourOf(iso: string | null | undefined): string | null {
  const time = iso ? Date.parse(iso) : Number.NaN;
  if (Number.isNaN(time)) return null;
  const date = new Date(time);
  return `${date.getHours()}${NBSP}h${NBSP}${String(date.getMinutes()).padStart(2, '0')}`;
}

const sameDay = (a: number, b: number): boolean => new Date(a).toDateString() === new Date(b).toDateString();

/** Infobulle de la marque « Cloud » d'une ligne d'Historique. */
export function cloudChipTitle(cloud: RunCloudView): string {
  if (cloud.kind === 'passage') return 'Passage de la routine claude.ai sans dépôt';
  const start = hourOf(cloud.debut);
  const back = hourOf(cloud.rapatrieLe);
  return [start ? `Tourné sur claude.ai à ${start}` : 'Tourné sur claude.ai', back ? `rapatrié à ${back}` : null].filter(Boolean).join(', ');
}

/** Moment d'une vérification : « il y a 5 min », « à 7 h 45 » le jour même, sinon « hier 7 h 45 », « lun. 30 nov. 7 h 45 ». */
export function whenChecked(iso: string, now: number): string {
  const time = Date.parse(iso);
  if (Number.isNaN(time)) return '—';
  if (Math.abs(now - time) < 60_000) return 'à l’instant';
  if (now - time >= 3_600_000 && sameDay(time, now)) return `à ${hourOf(iso)}`;
  return formatWhen(iso, now);
}

/**
 * État du rapatriement affiché à côté du bouton : vérification en cours, dernière vérification réussie (et, dans l'Historique,
 * ce qu'elle a rapporté), ou dernière vérification en échec quand elle est plus récente que la dernière réussie.
 */
export type RetrievalState =
  | { kind: 'running'; runId: string }
  | { kind: 'failed'; runId: string; at: string }
  | { kind: 'checked'; at: string; runId: string; rapatries: number }
  | { kind: 'never' };

export function retrievalState(view: RetrievalView): RetrievalState {
  const last = view.last;
  if (last !== null && last.status === 'EN_COURS') return { kind: 'running', runId: last.id };
  if (last !== null && last.id !== view.verifieRun && (view.verifieLe === null || last.createdAt > view.verifieLe)) {
    return { kind: 'failed', runId: last.id, at: last.endedAt ?? last.createdAt };
  }
  if (view.verifieLe !== null && view.verifieRun !== null) return { kind: 'checked', at: view.verifieLe, runId: view.verifieRun, rapatries: view.rapatries };
  return { kind: 'never' };
}

/** Suite de « Vérifié … » : ce que la dernière vérification a rapporté. */
export const rapatriesText = (n: number): string => (n === 0 ? 'rien de nouveau' : `${plural(n, 'run rapatrié', 'runs rapatriés')}`);

/** Horaire d'une routine décrit en clair : « Jours ouvrés à » + heure + fuseau ; `raw` quand l'expression sort des formes connues. */
export type HoraireText = { lead: string; time: string; zone: string } | { raw: string };

const DAY_NAMES = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];

export function describeHoraire(horaire: string): HoraireText {
  const text = horaire.trim();
  const zoneMatch = /^CRON_TZ=(\S+)\s+(.*)$/.exec(text);
  const tz = zoneMatch ? zoneMatch[1]! : null;
  const cron = zoneMatch ? zoneMatch[2]! : text;
  const fields = cron.split(/\s+/);
  if (fields.length !== 5) return { raw: text };
  const [m, h, dom, mon, dow] = fields as [string, string, string, string, string];
  if (!/^\d{1,2}$/.test(m) || !/^\d{1,2}$/.test(h) || Number(m) > 59 || Number(h) > 23 || dom !== '*' || mon !== '*') return { raw: text };
  const time = `${Number(h)}${NBSP}h${NBSP}${m.padStart(2, '0')}`;
  const zone = tz === null || tz === 'UTC' || tz === 'Etc/UTC' ? 'heure UTC' : tz === 'Europe/Paris' ? 'heure de Paris' : `fuseau ${tz}`;
  let lead: string;
  if (dow === '*') lead = 'Tous les jours à';
  else if (dow === '1-5' || dow === 'MON-FRI') lead = 'Jours ouvrés à';
  else if (/^[0-7](,[0-7])*$/.test(dow)) {
    const days = [...new Set(dow.split(',').map((day) => DAY_NAMES[Number(day) % 7]!))];
    lead = days.length === 1 ? `Chaque ${days[0]} à` : `${days.slice(0, -1).join(', ')} et ${days[days.length - 1]} à`;
    lead = lead.charAt(0).toUpperCase() + lead.slice(1);
  } else return { raw: text };
  return { lead, time, zone };
}

/** Âge au-delà duquel le paquet est signalé : la tâche du soir n'a pas tourné la veille (D369). */
export const PACK_STALE_MS = 36 * 3_600_000;

const dayIndex = (time: number): number => {
  const date = new Date(time);
  return Math.round(new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime() / 86_400_000);
};

/** Jours de calendrier depuis la construction du paquet (lundi 16 h vu vendredi : 4) ; null s'il n'est pas ancien. */
export function staleDays(construitLe: string, now: number): number | null {
  const built = Date.parse(construitLe);
  if (!Number.isFinite(built) || now - built < PACK_STALE_MS) return null;
  return Math.max(1, dayIndex(now) - dayIndex(built));
}

/** Commande qui prépare le corps d'une routine (ADR-0056), exemple jours ouvrés à 7 h 30. */
export const prepareCommand = (actionId: string): string => `agenticos cloud preparer ${actionId} --horaire "30 7 * * 1-5"`;
