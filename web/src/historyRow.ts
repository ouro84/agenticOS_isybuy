// Ligne d'historique : textes calculés sans React ni DOM (ADR-0034 §1 et §4). Tout ce qui vient d'un `meta.json` relu
// (paramètre, sujet) s'affiche en texte brut : ces fonctions ne produisent que des chaînes, jamais du balisage.
import { FAILURE_STATUSES, runTime } from './filters.ts';
import { formatCost, plural } from './format.ts';
import { costByModelLines, modelLabel } from './modelLabel.ts';
import type { RunParamPreview, RunsSubjectRef, RunSummary } from './api.ts';

const NBSP = ' ';

/**
 * Texte du paramètre principal : la valeur entre « » (espaces insécables) quand elle contient une espace, telle quelle
 * sinon (une clé de ticket reste nue) ; `more` vaut « +n » quand d'autres paramètres sont retenus.
 */
export function paramText(preview: RunParamPreview): { text: string; more: string | null } {
  const text = /\s/u.test(preview.value) ? `«${NBSP}${preview.value}${NBSP}»` : preview.value;
  return { text, more: preview.others > 0 ? `+${preview.others}` : null };
}

/** Puce du sujet rattaché : titre, sinon id brut (sujet supprimé ou illisible) ; null sans sujet. */
export function subjectChip(run: RunSummary, subjects: readonly RunsSubjectRef[]): { id: string; label: string; inferred: boolean } | null {
  const id = run.subjectId;
  if (!id) return null;
  const title = subjects.find((subject) => subject.id === id)?.title ?? '';
  return { id, label: title !== '' ? title : id, inferred: run.subjectInferred === true };
}

/**
 * Puce du modèle (#81, ADR-0042) : nom court du modèle relevé, puis le coût s'il est mesuré ; le détail par modèle va
 * dans le `title`. null sans modèle relevé (run d'avant #81, run pas encore démarré).
 */
export function modelChip(run: RunSummary): { text: string; title: string } | null {
  if (typeof run.model !== 'string' || run.model === '') return null;
  const cost = formatCost(run.costUsd);
  const lines = costByModelLines(run.costByModel);
  return {
    text: cost === null ? modelLabel(run.model) : `${modelLabel(run.model)} · ${cost}`,
    title: lines.length > 0 ? `Modèle du run. ${lines.join(' · ')}` : 'Modèle du run',
  };
}

/** Même motif que `SOURCE_PATTERN` du serveur (src/autonomy/triggers.ts) : le web n'importe rien de `src/`. */
const TRIGGER_SOURCE = /^[a-z0-9][a-z0-9-]{0,39}$/;

/** Source de déclencheur lisible (motif d'ADR-0050), sinon null : une source trompeuse n'entre dans aucun libellé. */
export const triggerSource = (source: unknown): string | null => (typeof source === 'string' && TRIGGER_SOURCE.test(source) ? source : null);

/**
 * Puce « auto » (#45, ADR-0050) : le run est parti sans clic. L'infobulle dit qui l'a lancé ; une source qui ne passe pas
 * le motif (serveur trompeur) n'y entre pas. null pour un run manuel, planifié ou d'un ancien serveur.
 */
export function autoChip(run: RunSummary): { text: string; title: string } | null {
  if (run.automatic === 'geste') return { text: 'auto', title: 'Décidé par iZy OS' };
  if (run.automatic !== 'declencheur') return null;
  const source = triggerSource(run.automaticSource);
  return { text: 'auto', title: source === null ? 'Lancé par un déclencheur' : `Lancé par ${source}` };
}

const TRIGGER_KEY = /^[A-Za-z0-9][A-Za-z0-9:._-]{0,119}$/;

/** Clé d'événement lisible (motif d'ADR-0050), sinon null. */
export const triggerKey = (key: unknown): string | null => (typeof key === 'string' && TRIGGER_KEY.test(key) ? key : null);

/**
 * « Lancé par sonde-jira · événement jira:IDT-1:recette » (fiche du run) ; une source ou une clé hors motif (serveur
 * trompeur) n'y entre pas.
 */
export function launchedByText(source: string | null | undefined, key: string | null | undefined): string {
  const by = typeof source === 'string' && TRIGGER_SOURCE.test(source) ? `Lancé par ${source}` : 'Lancé par un déclencheur';
  const clean = triggerKey(key);
  return clean === null ? by : `${by} · événement ${clean}`;
}

const DAYS_SHOWN = 30;

/** « Relevé · n runs sur 30 jours, x pannes » : les 30 derniers jours civils (aujourd'hui compris), runs sans date écartés. */
export function releveSummary(runs: readonly RunSummary[], now: number): string {
  const since = new Date(now);
  since.setDate(since.getDate() - (DAYS_SHOWN - 1));
  since.setHours(0, 0, 0, 0);
  let total = 0;
  let failures = 0;
  for (const run of runs) {
    const time = runTime(run);
    if (Number.isNaN(time) || time < since.getTime()) continue;
    total += 1;
    if (FAILURE_STATUSES.includes(run.status)) failures += 1;
  }
  return `Relevé · ${plural(total, 'run', 'runs')} sur ${DAYS_SHOWN} jours, ${plural(failures, 'panne', 'pannes')}`;
}

const monthShortUtc = new Intl.DateTimeFormat('fr-FR', { month: 'short', timeZone: 'UTC' });

/**
 * Pied d'une colonne par semaine (#101, D203, forme R2) : jour et mois courts du lundi, l'un sous l'autre. Le mois se
 * répète sous chaque colonne : elle se lit seule, sans chercher le changement de mois plus à gauche. Lu en UTC : la clé
 * est une date civile, le fuseau du poste ne la décale pas.
 */
export function weekAxisLabel(mondayIso: string): { day: string; month: string } {
  const [year, month, day] = mondayIso.split('-').map(Number) as [number, number, number];
  return { day: String(day), month: monthShortUtc.format(new Date(Date.UTC(year, month - 1, day))) };
}

/** Légende du relevé : la datation par lundi ne se dit qu'une fois, ici, pas dans chaque colonne. */
export function releveUnit(count: number, weekly: boolean): string {
  const span = `${plural(count, weekly ? 'semaine' : 'jour', weekly ? 'semaines' : 'jours')} d’activité`;
  return `${span}${weekly ? ', chaque semaine est datée de son lundi' : ''} · une case par run · cases éteintes hors filtre`;
}
