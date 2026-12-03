// Modèle du formulaire de planification (#75, ADR-0051) : pur. Brouillon ↔ modèle de fréquence, validation et aperçu des
// prochains passages (calculés dans le navigateur par `nextOccurrences`, le Planificateur fait foi pour le réel).

import { describeFrequency, nextOccurrences, validateFrequency, WEEKDAYS } from '../../src/schedule/models.ts';
import type { Frequency, ModelType, Weekday } from '../../src/schedule/models.ts';
import type { ChoosableParam, PlanningView } from './planningApi.ts';

/** Aide d'un paramètre de date (ex. `date` des rituels) : vide, c'est le fournisseur qui résout la prochaine séance non passée. */
export const DATE_PARAM_HINT = 'Laisser vide pour viser la prochaine séance ; une date fixe vise la même séance à chaque passage.';

/** Paramètre dont le motif est une date `AAAA-MM-JJ` (écrit `[0-9]{4}-…` ou `\d{4}-…`), ou nommé `date`. */
export function isDateParam(param: ChoosableParam): boolean {
  return /(?:\[0-9\]|\\d)\{4\}-(?:\[0-9\]|\\d)\{2\}-(?:\[0-9\]|\\d)\{2\}/.test(param.pattern) || param.name.toLowerCase() === 'date';
}

export interface Draft {
  model: ModelType;
  heure: string;
  semaines: number;
  jours: Weekday[];
  heures: number;
  debut: string;
  fin: string;
  plage: 'tous' | 'ouvres';
  /** Valeur saisie par paramètre choisissable ; '' = non écrit (l'action prend son défaut). */
  params: Record<string, string>;
}

export const MODEL_LABELS: Record<ModelType, string> = {
  quotidien: 'Quotidien',
  'jours-ouvres': 'Jours ouvrés',
  hebdomadaire: 'Hebdomadaire',
  'toutes-les-n-heures': 'Toutes les N heures',
};

export const DAY_SHORT: Record<Weekday, string> = { lun: 'L', mar: 'M', mer: 'Me', jeu: 'J', ven: 'V', sam: 'S', dim: 'D' };

export const WEEK_CHOICES = [1, 2, 3, 4] as const;
export const HOUR_CHOICES = [1, 2, 3, 4, 6, 8, 12] as const;

const BASE: Draft = { model: 'quotidien', heure: '07:30', semaines: 1, jours: ['lun'], heures: 2, debut: '08:00', fin: '18:00', plage: 'ouvres', params: {} };

/** Brouillon d'ouverture : le réglage lu de la tâche, sinon un réglage neutre. */
export function draftFrom(frequency: Frequency | null, params: Record<string, string> = {}): Draft {
  const draft: Draft = { ...BASE, jours: [...BASE.jours], params: { ...params } };
  if (frequency === null) return draft;
  draft.model = frequency.type;
  if (frequency.type === 'quotidien' || frequency.type === 'jours-ouvres') draft.heure = frequency.heure;
  else if (frequency.type === 'hebdomadaire') Object.assign(draft, { heure: frequency.heure, semaines: frequency.semaines, jours: [...frequency.jours] });
  else Object.assign(draft, { heures: frequency.heures, debut: frequency.debut, fin: frequency.fin, plage: frequency.jours });
  return draft;
}

/** Modèle brut du brouillon, tel que le serveur le validera. */
export function frequencyOf(draft: Draft): unknown {
  switch (draft.model) {
    case 'quotidien':
    case 'jours-ouvres':
      return { type: draft.model, heure: draft.heure };
    case 'hebdomadaire':
      return { type: 'hebdomadaire', jours: WEEKDAYS.filter((day) => draft.jours.includes(day)), heure: draft.heure, semaines: draft.semaines };
    case 'toutes-les-n-heures':
      return { type: 'toutes-les-n-heures', heures: draft.heures, debut: draft.debut, fin: draft.fin, jours: draft.plage };
  }
}

export type DraftCheck = { ok: true; frequency: Frequency } | { ok: false; reason: string };

/** Validation du serveur (`validateFrequency`), rejouée ici pour désactiver « Enregistrer » avant l'envoi. */
export function checkDraft(draft: Draft): DraftCheck {
  const checked = validateFrequency(frequencyOf(draft));
  return checked.ok ? { ok: true, frequency: checked.value } : { ok: false, reason: checked.reason };
}

/** Paramètres à envoyer : saisis, non vides, différents du défaut. Le serveur et le CLI revalident (motif, jeu de caractères). */
export function paramsToSend(draft: Draft, choosable: readonly ChoosableParam[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const param of choosable) {
    const value = (draft.params[param.name] ?? '').trim();
    if (value !== '' && value !== param.default) out[param.name] = value;
  }
  return out;
}

/** Message d'un champ de paramètre : motif du manifeste appliqué à la valeur entière ; null si bon ou vide. */
export function paramProblem(param: ChoosableParam, value: string): string | null {
  const text = value.trim();
  if (text === '') return null;
  let pattern: RegExp;
  try {
    pattern = new RegExp(`^(?:${param.pattern})$`);
  } catch {
    return null;
  }
  if (!pattern.test(text)) return `Doit respecter le motif ${param.pattern}`;
  if (!/^[A-Za-z0-9][A-Za-z0-9._:-]{0,63}$/.test(text)) return 'Lettres, chiffres, point, deux-points, tiret ou souligné ; ni espace ni guillemet (64 au plus)';
  return null;
}

const dayFmt = new Intl.DateTimeFormat('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' });
const hourFmt = new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit' });

/** Phrase d'aperçu : « mer. 9 déc. 07:30, puis mer. 16 déc., mer. 23 déc. » ; vide si le brouillon est invalide. */
export function previewText(frequency: Frequency, now: Date, anchorDate?: string): string | null {
  const dates = nextOccurrences(frequency, now, frequency.type === 'toutes-les-n-heures' ? 4 : 3, anchorDate);
  if (dates.length === 0) return null;
  const [first, ...rest] = dates;
  const head = `${dayFmt.format(first!)} ${hourFmt.format(first!)}`;
  if (rest.length === 0) return head;
  const tail = frequency.type === 'toutes-les-n-heures'
    ? rest.map((d) => (d.toDateString() === first!.toDateString() ? hourFmt.format(d) : `${dayFmt.format(d)} ${hourFmt.format(d)}`)).join(', ')
    : rest.map((d) => dayFmt.format(d)).join(', ');
  return `${head}, puis ${tail}`;
}

export { describeFrequency };

const sameJson = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

/** Le brouillon diffère-t-il du réglage lu dans `view` ? (Jours dans l'ordre de la semaine, paramètres triés.) */
export function isDraftDirty(draft: Draft, view: PlanningView): boolean {
  const base = draftFrom(view.task?.frequency ?? null, view.task?.params ?? {});
  const norm = (d: Draft) => ({
    ...d, jours: WEEKDAYS.filter((day) => d.jours.includes(day)), params: Object.fromEntries(Object.entries(d.params).filter(([, v]) => v !== '').sort(([a], [b]) => a.localeCompare(b))),
  });
  return !sameJson(norm(draft), norm(base));
}

/**
 * Que faire d'une nouvelle `planning` servie (relecture périodique, événement de run) : `reset` rouvre le formulaire sur le réglage lu ;
 * `view-only` ne remplace que ce qui s'affiche (réglage, prochain passage), jamais le brouillon, le formulaire ouvert ni la confirmation
 * de suppression. Pas de `reset` pendant une écriture (sa réponse fait foi) ni quand le brouillon diffère déjà du réglage lu.
 */
export function servedAction(local: { busy: boolean; draft: Draft; view: PlanningView }): 'view-only' | 'reset' {
  if (local.busy) return 'view-only';
  return isDraftDirty(local.draft, local.view) ? 'view-only' : 'reset';
}

/** Un formulaire ouvert reste ouvert tant que la tâche est la même (chemin, état, modifiable) ; sinon il se referme. */
export function keepsEditing(prev: PlanningView, next: PlanningView, editing: boolean): boolean {
  if (!editing) return false;
  const shape = (v: PlanningView) => (v.task ? [v.task.path, v.task.enabled, v.task.modifiable] : null);
  return sameJson(shape(prev), shape(next));
}
