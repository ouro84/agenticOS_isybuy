// Modèle pur des sujets (ADR-0029) : textes de rattachement, filtrage, préremplissage, lien Jira.
// Aucune dépendance au DOM : testé par node --test.

import type { SubjectAttachment, SubjectItem, SubjectPrefill, SubjectStep } from './api.ts';

/**
 * Texte du badge d'un run : toujours écrit, jamais porté par la seule couleur.
 * Explicite : le titre ; déduit : « titre · déduit » ; ambigu : « Sujet ambigu (IDT-9) » ; introuvable : « Sujet introuvable » ; fichier du sujet illisible : « Sujet illisible ».
 */
export function attachmentText(attachment: SubjectAttachment): string {
  switch (attachment.kind) {
    case 'explicite':
      if (attachment.unreadable) return 'Sujet illisible';
      return attachment.missing || attachment.title === null ? 'Sujet introuvable' : attachment.title;
    case 'deduit':
      return `${attachment.title} · déduit`;
    case 'ambigu':
      return `Sujet ambigu (${attachment.keys.join(', ')})`;
  }
}

/** Le badge mène à la page du sujet sauf pour un rattachement ambigu ou un sujet introuvable : id du sujet, ou null. */
export function attachmentTarget(attachment: SubjectAttachment): string | null {
  if (attachment.kind === 'ambigu') return null;
  if (attachment.kind === 'explicite' && attachment.missing) return null;
  return attachment.id;
}

/** Sujets proposés au lancement : les actifs, dans l'ordre reçu. */
export function activeSubjects(items: readonly SubjectItem[]): SubjectItem[] {
  return items.filter((item) => item.status === 'actif');
}

/** Préremplissage de l'étape d'un sujet pour une action, ou null si l'action n'est pas une étape de son parcours. */
export function prefillOf(item: Pick<SubjectItem, 'prefill'>, actionId: string): SubjectPrefill | null {
  return Object.hasOwn(item.prefill, actionId) ? item.prefill[actionId]! : null;
}

/**
 * Lien Jira d'une clé : `base` (configuration `jiraBrowseUrl`) suivi de la clé encodée ; null sans base valide,
 * pour que la clé reste du texte. Seules les adresses http et https sont reconnues.
 */
export function jiraHref(base: string | null | undefined, key: string): string | null {
  if (typeof base !== 'string' || !/^https?:\/\//i.test(base)) return null;
  return `${base}${encodeURIComponent(key)}`;
}

// ---------- Parcours : étape suivante, étapes sans action ----------

type StepLike = Pick<SubjectStep, 'id' | 'kind' | 'lastRun' | 'declaredAction'>;

/** Statuts qui comptent une étape comme faite (D18) : le dernier run a livré, même à décider ou incomplet. */
const DONE_STATUSES: readonly string[] = ['OK', 'A_VALIDER', 'PARTIEL'];

/** L'étape est faite (D18) : le dernier run de son action est OK, A_VALIDER ou PARTIEL. */
export function isStepDone(step: Pick<SubjectStep, 'kind' | 'lastRun'>): boolean {
  return step.kind === 'action' && step.lastRun !== null && DONE_STATUSES.includes(step.lastRun.status);
}

/** Où en est un sujet dans son parcours (voir `nextStep`). */
export interface NextStep<S extends StepLike> {
  /** Étape qui sert de repère : la dernière de la liste dont le dernier run la compte pour faite ; null si aucune. */
  done: S | null;
  /** Rappel sur l'étape faite : « propositions à décider » (A_VALIDER), « partiel » (PARTIEL) ; null pour OK ou sans repère. */
  doneNote: 'propositions à décider' | 'partiel' | null;
  /** Étape dont le dernier run est en cours, après le repère : le bloc dit « en cours », sans relance. Alors `next` est null. */
  running: S | null;
  /** Jalons sautés entre le repère et l'étape suivante (rien à lancer : ils se passent à la main). */
  skipped: S[];
  /** Première étape à action après le repère ; null si le parcours n'a plus d'action à lancer, ou si une étape est en cours. */
  next: S | null;
}

/**
 * Étape suivante d'un sujet, calculée dans l'ordre de la liste du parcours (le chemin principal : les arcs `apres`, retours
 * et cycles, ne servent pas ici). Règle D18 : le dernier run d'une étape la compte comme faite s'il est OK, A_VALIDER ou
 * PARTIEL ; le repère est la DERNIÈRE étape de la liste dans ce cas, et `doneNote` rappelle « propositions à décider » ou
 * « partiel ». L'étape suivante est la première étape portant une action qui vient après le repère, les jalons du milieu
 * étant sautés. Sans repère, on part de la tête du parcours. Un dernier run EN_COURS après le repère est `running` :
 * rien n'est proposé (`next` est null). PANNE, A_REPONDRE, ECHEC, TIMEOUT, ARRETE, INCONNU ne font pas avancer : l'étape
 * se reprend, elle est proposée. Rien après le repère : `next` est null.
 */
export function nextStep<S extends StepLike>(steps: readonly S[]): NextStep<S> {
  let doneIndex = -1;
  steps.forEach((step, index) => {
    if (isStepDone(step)) doneIndex = index;
  });
  const after = steps.slice(doneIndex + 1);
  const done = doneIndex >= 0 ? steps[doneIndex]! : null;
  const status = done?.lastRun?.status;
  const doneNote = status === 'A_VALIDER' ? 'propositions à décider' : status === 'PARTIEL' ? 'partiel' : null;
  const running = after.find((step) => step.kind === 'action' && step.lastRun?.status === 'EN_COURS') ?? null;
  const nextIndex = running ? after.indexOf(running) : after.findIndex((step) => step.kind === 'action');
  const skipped = nextIndex >= 0 ? after.slice(0, nextIndex).filter((step) => step.kind === 'jalon') : after.filter((step) => step.kind === 'jalon');
  return { done, doneNote, running, skipped, next: running || nextIndex < 0 ? null : after[nextIndex]! };
}

/** Étapes devenues jalons faute d'action au registre (action déclarée mais introuvable) : testabilité du parcours (D17). */
export function stepsWithoutAction<S extends StepLike>(steps: readonly S[]): S[] {
  return steps.filter((step) => step.kind === 'jalon' && step.declaredAction !== null);
}

/** Étape d'une action : la première de la liste qui la porte ; null si aucune. */
export function stepOfAction<S extends Pick<SubjectStep, 'action'>>(steps: readonly S[], actionId: string): S | null {
  return steps.find((step) => step.action?.id === actionId) ?? null;
}

/** « 1 étape sans action : testabilité », « 2 étapes sans action : testabilité, recette ». */
export function stepsWithoutActionText(steps: readonly Pick<SubjectStep, 'label'>[]): string {
  return `${steps.length} ${steps.length > 1 ? 'étapes' : 'étape'} sans action : ${steps.map((step) => step.label.toLowerCase()).join(', ')}`;
}

// ---------- Liste, lancement, palette ----------

/** Sujets groupés par parcours, dans l'ordre reçu (premier sujet de chaque parcours) : étiquette du parcours, ou son id s'il est inconnu. */
export function groupByJourney<T extends Pick<SubjectItem, 'journeyId' | 'journey'>>(items: readonly T[]): { journeyId: string; label: string; items: T[] }[] {
  const groups: { journeyId: string; label: string; items: T[] }[] = [];
  for (const item of items) {
    const group = groups.find((candidate) => candidate.journeyId === item.journeyId);
    if (group) group.items.push(item);
    else groups.push({ journeyId: item.journeyId, label: item.journey?.label ?? item.journeyId, items: [item] });
  }
  return groups;
}

const MARKS = /\p{M}+/gu;
const fold = (text: string): string => text.toLowerCase().normalize('NFD').replace(MARKS, '');

/**
 * Sujets de la palette : sans texte, les sujets actifs ; avec du texte, tous (clos compris) dont le titre, l'id, une clé
 * Jira ou le parcours contient chaque mot, sans accents ni casse.
 */
export function matchSubjects<T extends Pick<SubjectItem, 'id' | 'title' | 'status' | 'jira' | 'journeyId' | 'journey'>>(items: readonly T[], query: string): T[] {
  const terms = fold(query).split(/\s+/).filter(Boolean);
  if (terms.length === 0) return items.filter((item) => item.status === 'actif');
  return items.filter((item) => {
    const haystack = fold(`${item.title} ${item.id} ${item.jira.join(' ')} ${item.journey?.label ?? item.journeyId}`);
    return terms.every((term) => haystack.includes(term));
  });
}

const ALL_SUBJECTS_WORDS = ['tous', 'les', 'sujets', 'sujet', 'liste', 'parcours'];

/**
 * « Tous les sujets » (entrée de la palette qui mène à la liste) : sans texte, ou si chaque mot tapé est le début d'un mot
 * de « tous les sujets sujet liste parcours ». Une sous-chaîne ne suffit pas : « ets » ou « ours » ne visent pas la liste.
 */
export function matchesAllSubjects(query: string): boolean {
  const terms = fold(query).split(/\s+/).filter(Boolean);
  return terms.every((term) => ALL_SUBJECTS_WORDS.some((word) => word.startsWith(term)));
}

/**
 * Le texte tapé vise la liste sans ambiguïté : des mots entiers (« sujet », « tous les », « liste »). Un début de mot
 * (« pa », « l », « su ») peut aussi être le début d'un titre : un sujet trouvé passe alors avant « Tous les sujets ».
 */
export function isAllSubjectsQuery(query: string): boolean {
  const terms = fold(query).split(/\s+/).filter(Boolean);
  return terms.length > 0 && terms.every((term) => ALL_SUBJECTS_WORDS.includes(term));
}

/** Valeurs proposées par l'étape d'un sujet pour une action : seuls les noms déclarés par l'action ; null hors parcours. */
export function proposalFor(
  item: Pick<SubjectItem, 'prefill'>,
  actionId: string,
  declared: readonly string[],
): SubjectPrefill | null {
  const step = prefillOf(item, actionId);
  if (!step) return null;
  return { stepId: step.stepId, params: Object.fromEntries(Object.entries(step.params).filter(([name]) => declared.includes(name))) };
}

/** Deux propositions disent-elles la même chose (étape et valeurs) ? */
export function sameProposal(a: SubjectPrefill | null, b: SubjectPrefill | null): boolean {
  if (a === null || b === null) return a === b;
  const left = Object.entries(a.params);
  return a.stepId === b.stepId && left.length === Object.keys(b.params).length && left.every(([name, value]) => b.params[name] === value);
}

/**
 * Applique la proposition `next` aux valeurs du formulaire. Ce que l'ancienne proposition `previous` avait posé et que
 * personne n'a touché revient au défaut. Puis les valeurs de `next` : `overwrite` (choix d'un sujet) remplace tout ce qui
 * n'est pas verrouillé ; sans `overwrite` (relecture d'un sujet modifié à la main), une valeur que l'utilisateur a
 * changée n'est jamais remplacée. `locked` : valeurs d'un run rejoué.
 */
export function applyProposal(
  values: Record<string, string>,
  previous: Record<string, string>,
  next: Record<string, string>,
  defaults: Record<string, string>,
  locked: ReadonlySet<string>,
  overwrite: boolean,
): Record<string, string> {
  const out = { ...values };
  for (const [name, value] of Object.entries(previous)) {
    if (out[name] === value) out[name] = defaults[name] ?? '';
  }
  for (const [name, value] of Object.entries(next)) {
    if (locked.has(name)) continue;
    if (overwrite || out[name] === (defaults[name] ?? '')) out[name] = value;
  }
  return out;
}
