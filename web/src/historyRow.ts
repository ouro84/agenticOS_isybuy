// Ligne d'historique : textes calculés sans React ni DOM (ADR-0034 §1 et §4). Tout ce qui vient d'un `meta.json` relu
// (paramètre, sujet) s'affiche en texte brut : ces fonctions ne produisent que des chaînes, jamais du balisage.
import { FAILURE_STATUSES, runTime } from './filters.ts';
import { plural } from './format.ts';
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
