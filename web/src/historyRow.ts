// Ligne d'historique : textes calculés sans React ni DOM (ADR-0034 §1 et §4). Tout ce qui vient d'un `meta.json` relu
// (paramètre, sujet) s'affiche en texte brut : ces fonctions ne produisent que des chaînes, jamais du balisage.
import { formatCost } from './format.ts';
import { costByModelLines, modelLabel } from './modelLabel.ts';
import { providerLabel } from './provider.ts';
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

/**
 * Infobulle technique d'une ligne (#131) : fournisseur, puis modèle et coût quand ils sont relevés. Ils ont quitté la ligne ;
 * la fiche du run garde le détail par modèle.
 */
export function techTitle(run: RunSummary): string {
  const model = modelChip(run);
  return model ? `${providerLabel(run.provider)} · ${model.text}` : providerLabel(run.provider);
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
