// Modèle pur des sujets (ADR-0029, ADR-0032) : textes de rattachement, filtrage, préremplissage, lien Jira, frise (libellés,
// gestes, arcs, refus).
// Aucune dépendance au DOM : testé par node --test.

import type { Gesture, StepNote, StepState, SubjectAttachment, SubjectItem, SubjectPrefill, TimelineNext, TimelineStep } from './api.ts';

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

/** Préremplissage d'un sujet pour une action (étape de son parcours et/ou `from_subject` du manifeste), ou null sans aucun. */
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

// ---------- Frise d'un sujet (ADR-0032) : le serveur calcule, le web met en phrase et en gestes ----------

/** Un mot par état d'étape : la couleur ne porte jamais seule. */
const STATE_WORDS: Record<StepState, string> = {
  'a-faire': 'à faire',
  'en-cours': 'en cours',
  fait: 'fait',
  'a-reprendre': 'à reprendre',
  'sans-objet': 'sans objet',
};

export const stateWord = (state: StepState): string => STATE_WORDS[state];

/** Les cinq états, dans l'ordre de la légende. */
export const STEP_STATES: readonly StepState[] = ['a-faire', 'en-cours', 'fait', 'a-reprendre', 'sans-objet'];

const NOTE_WORDS: Record<NonNullable<StepNote>, string> = {
  partiel: 'partiel',
  'propositions-a-decider': 'propositions à décider',
  'revision-a-valider': 'révision à valider',
  'propositions-refusees': 'propositions refusées',
  'questions-a-repondre': 'questions à répondre',
  'revision-rouverte': 'révision rouverte',
  echec: 'dernier run en échec',
};

/** Rappel d'une étape, en mots ; null sans rappel. */
export const noteText = (note: StepNote): string | null => (note === null ? null : NOTE_WORDS[note]);

/** Les rappels « à valider » et « partiel » gardent la couleur de leur statut de run (D18) ; les autres suivent l'état. */
export function noteTone(note: StepNote): 'a-valider' | 'partiel' | null {
  if (note === 'propositions-a-decider' || note === 'revision-a-valider') return 'a-valider';
  return note === 'partiel' ? 'partiel' : null;
}

/** Fin de chemin dite en une phrase (bloc « Étape suivante »). */
export function endText(end: NonNullable<TimelineNext['end']>): string {
  switch (end) {
    case 'complete':
      return 'Parcours terminé : toutes les étapes sont faites ou sans objet.';
    case 'end-of-path':
      return 'Fin du chemin : des étapes restent à faire hors du chemin, la frise les montre.';
    case 'closed':
      return 'Sujet clos : la frise est en lecture seule. Repasser son statut à « actif » dans son sujet.yaml pour le rouvrir.';
  }
}

/** « Ensuite » d'une tuile : une étape, « en cours », « parcours terminé », fin du chemin, sujet clos ; null si le parcours est inconnu. */
export type NextText =
  | { kind: 'step'; label: string }
  | { kind: 'running' }
  | { kind: 'done' }
  | { kind: 'end' }
  | { kind: 'closed' }
  | null;

/** Met en phrase le bloc `next` reçu du serveur : une étape en cours d'abord, puis l'étape principale, puis la fin du chemin. */
export function nextTextOf(next: TimelineNext | null): NextText {
  if (next === null) return null;
  if (next.running.length > 0) return { kind: 'running' };
  if (next.end === 'closed') return { kind: 'closed' };
  if (next.principal) return { kind: 'step', label: next.principal.label };
  if (next.end === 'complete') return { kind: 'done' };
  if (next.end === 'end-of-path') return { kind: 'end' };
  return null;
}

/** Étapes dont l'action est inconnue ou non lançable : testabilité du parcours (D17). */
export function stepsWithoutAction<S extends Pick<TimelineStep, 'kind' | 'declaredAction'>>(steps: readonly S[]): S[] {
  return steps.filter((step) => step.kind === 'jalon' && step.declaredAction !== null);
}

/** Étape d'une action : la première de la liste qui la porte ; null si aucune (règle de #36, D63). */
export function stepOfAction<S extends Pick<TimelineStep, 'action'>>(steps: readonly S[], actionId: string): S | null {
  return steps.find((step) => step.action?.id === actionId) ?? null;
}

/** « 1 étape sans action : testabilité », « 2 étapes sans action : testabilité, recette ». */
export function stepsWithoutActionText(steps: readonly Pick<TimelineStep, 'label'>[]): string {
  return `${steps.length} ${steps.length > 1 ? 'étapes' : 'étape'} sans action : ${steps.map((step) => step.label.toLowerCase()).join(', ')}`;
}

/** Runs d'une étape : ceux dont l'étape de l'action est elle (jamais montrés deux fois). */
export function runsOfStep<R extends { actionId: string }>(runs: readonly R[], steps: readonly TimelineStep[], step: TimelineStep): R[] {
  return step.action ? runs.filter((run) => stepOfAction(steps, run.actionId)?.id === step.id) : [];
}

/** Runs rattachés dont l'action n'est une étape d'aucun parcours : jamais perdus de vue. */
export function offRouteRuns<R extends { actionId: string }>(runs: readonly R[], steps: readonly TimelineStep[]): R[] {
  return runs.filter((run) => stepOfAction(steps, run.actionId) === null);
}

/** Le run qui fait foi d'abord, les autres dans l'ordre reçu. */
export function orderRuns<R extends { id: string }>(runs: readonly R[], rulingRunId: string | null): R[] {
  const ruling = rulingRunId === null ? undefined : runs.find((run) => run.id === rulingRunId);
  return ruling ? [ruling, ...runs.filter((run) => run !== ruling)] : [...runs];
}

/** Étape choisie à l'ouverture : la principale, sinon une étape en cours, sinon le repère, sinon la première ; null sans étape. */
export function defaultStep(steps: readonly Pick<TimelineStep, 'id'>[], next: TimelineNext): string | null {
  const known = (id: string | undefined): string | null => (id !== undefined && steps.some((step) => step.id === id) ? id : null);
  return known(next.principal?.stepId) ?? known(next.running[0]) ?? known(next.anchor?.stepId) ?? steps[0]?.id ?? null;
}

/** Un arc de la frise : de l'étape `from` à l'étape `to` (rangs `fromIndex`, `toIndex`), à la hauteur `lane` (0 = la plus proche du rail). */
export interface Arc {
  from: string;
  to: string;
  fromIndex: number;
  toIndex: number;
  lane: number;
}

/**
 * Arcs de la frise, d'après `after` : une étape citée par une étape plus loin, non contiguë, donne une branche (au-dessus
 * du rail) ; une étape citée par une étape plus haut donne un retour (sous les noms). L'étape précédente, c'est le rail ;
 * une étape qui se cite elle-même ou un id inconnu ne dessine rien. Deux arcs qui se chevauchent prennent deux hauteurs.
 */
export function timelineArcs(steps: readonly Pick<TimelineStep, 'id' | 'after'>[]): { branches: Arc[]; returns: Arc[] } {
  const ids = steps.map((step) => step.id);
  const branches: Arc[] = [];
  const returns: Arc[] = [];
  const place = (list: Arc[], from: string, to: string, i: number, j: number): void => {
    const lo = Math.min(i, j);
    const hi = Math.max(i, j);
    let lane = 0;
    while (list.some((used) => used.lane === lane && !(hi <= Math.min(used.fromIndex, used.toIndex) || lo >= Math.max(used.fromIndex, used.toIndex)))) lane += 1;
    list.push({ from, to, fromIndex: i, toIndex: j, lane });
  };
  steps.forEach((step, j) => {
    for (const from of step.after) {
      const i = ids.indexOf(from);
      if (i < 0 || i === j || i === j - 1) continue;
      if (i < j) place(branches, from, step.id, i, j);
      else place(returns, from, step.id, i, j);
    }
  });
  return { branches, returns };
}

/** Ce qui relie une étape aux autres, en mots (les arcs dessinés sont décoratifs). */
export function stepLinks(
  steps: readonly Pick<TimelineStep, 'id' | 'label' | 'after'>[],
  step: Pick<TimelineStep, 'id' | 'label' | 'after'>,
): { returnFrom: string[]; afterAny: string[]; leadsTo: string[] } {
  const index = steps.findIndex((candidate) => candidate.id === step.id);
  const label = (id: string): string => steps.find((candidate) => candidate.id === id)?.label ?? id;
  const earlier = step.after.filter((id) => steps.findIndex((candidate) => candidate.id === id) < index);
  const leadsTo = steps.filter((candidate, j) => j > index && candidate.after.includes(step.id)).map((candidate) => candidate.label);
  return {
    returnFrom: steps.filter((candidate, j) => j > index && step.after.includes(candidate.id)).map((candidate) => candidate.label),
    afterAny: earlier.length > 1 ? earlier.map(label) : [],
    leadsTo: leadsTo.length > 1 ? leadsTo : [],
  };
}

// ---------- Gestes ----------

/** Geste d'une étape dans le détail. `lancer` ouvre le formulaire prérempli ; `continuer` ouvre le CR du run, zone Continuer ouverte. */
export type StepGesture = 'rejouer' | 'continuer' | 'lancer' | 'fait' | 'sans-objet' | 'annuler' | 'suivre';

export interface StepGestures {
  /** Au plus deux, visibles. */
  shown: StepGesture[];
  /** « Autres gestes ». */
  menu: StepGesture[];
}

/**
 * Gestes du détail d'une étape (D69 à D71). Sujet clos : aucun. En cours : suivre le run, rien d'autre (une marque posée
 * pendant un run est refusée par le serveur). Une étape de révision ne se lance jamais de la frise : seulement les marques.
 * Une marque qui fait foi s'annule ; une marque dépassée par un run reste annulable, au menu.
 */
export function stepGestures(step: TimelineStep, closed: boolean): StepGestures {
  if (closed) return { shown: [], menu: [] };
  if (step.state === 'en-cours') return { shown: ['suivre'], menu: [] };
  const marks: StepGesture[] = [];
  if (step.state !== 'fait') marks.push('fait');
  if (step.state !== 'sans-objet') marks.push('sans-objet');
  const rulingMark = step.ruling?.kind === 'marque';
  const lancer: StepGesture[] = step.launch !== null && step.kind === 'action' && !step.action?.questionsOnly ? ['lancer'] : [];
  if (step.kind === 'jalon') {
    return step.mark !== null ? { shown: ['annuler'], menu: marks } : { shown: ['fait'], menu: ['sans-objet'] };
  }
  if (rulingMark) {
    // Une marque plus récente l'emporte, mais le dernier run reste rejouable et continuable (D71).
    const resumeAfterMark: StepGesture[] = step.replay !== null ? ['rejouer', 'continuer'] : [];
    return { shown: ['annuler'], menu: [...resumeAfterMark, ...lancer, ...marks] };
  }
  const resume: StepGesture[] = [];
  if (step.ruling?.kind === 'run') {
    if (step.replay !== null) resume.push('rejouer');
    resume.push('continuer');
  }
  const cancel: StepGesture[] = step.mark !== null ? ['annuler'] : [];
  if (resume.length === 0) return { shown: lancer, menu: [...marks, ...cancel] };
  return { shown: resume, menu: [...lancer, ...marks, ...cancel] };
}

/** Geste principal d'une étape proposée par `next` : ce que le bloc « Étape suivante » met en avant (D70). */
export type PrimaryAction =
  | { kind: 'launch'; params: Record<string, string> }
  | { kind: 'form'; missing: string[] }
  | { kind: 'resume'; replayRunId: string | null; continueRunId: string | null }
  | { kind: 'mark' }
  | { kind: 'origin'; runId: string }
  | { kind: 'wait'; runId: string }
  | { kind: 'none' };

export function primaryAction(step: TimelineStep | undefined, gesture: Gesture): PrimaryAction {
  if (!step) return { kind: 'none' };
  const ruling = step.ruling;
  switch (gesture) {
    case 'lancer':
      if (step.launch?.mode === 'direct') return { kind: 'launch', params: step.launch.params };
      return step.launch !== null ? { kind: 'form', missing: step.launch.missing } : { kind: 'none' };
    case 'formulaire':
      return step.launch !== null ? { kind: 'form', missing: step.launch.mode === 'form' ? step.launch.missing : [] } : { kind: 'none' };
    case 'reprendre':
      return { kind: 'resume', replayRunId: step.replay?.runId ?? null, continueRunId: ruling?.kind === 'run' ? ruling.runId : null };
    case 'marquer':
      return { kind: 'mark' };
    case 'envoyer': {
      const runId = step.origin?.runId ?? (ruling?.kind === 'envoi' ? ruling.originRunId : null);
      return runId === null ? { kind: 'none' } : { kind: 'origin', runId };
    }
    case 'attendre': {
      const runId = rulingRunId(step);
      return runId === null ? { kind: 'none' } : { kind: 'wait', runId };
    }
  }
}

/** Run à ouvrir pour suivre ou reprendre une étape : le run qui fait foi, ou la dernière suite de l'envoi d'une révision ; null sans run. */
export function rulingRunId(step: Pick<TimelineStep, 'ruling'>): string | null {
  const ruling = step.ruling;
  if (ruling?.kind === 'run') return ruling.runId;
  return ruling?.kind === 'envoi' ? ruling.latestRunId : null;
}

/** Rappels du bloc « Étape suivante » : étapes faites dont il reste une décision, avec le run à ouvrir (la dernière suite pour une révision). */
export function reminders(steps: readonly TimelineStep[]): { step: TimelineStep; runId: string }[] {
  const out: { step: TimelineStep; runId: string }[] = [];
  for (const step of steps) {
    if (noteTone(step.note) !== 'a-valider') continue;
    const runId = rulingRunId(step);
    if (runId !== null) out.push({ step, runId });
  }
  return out;
}

// ---------- Lancement direct confirmé, refus ----------

/** Cible du lancement dans la confirmation : la clé Jira principale du sujet, sinon son titre. */
export const launchTarget = (subject: { jira: readonly string[]; title: string }): string => subject.jira[0] ?? subject.title;

/** Confirmation d'une ligne du lancement direct (D70). */
export const launchQuestion = (label: string, subject: { jira: readonly string[]; title: string }): string => `Lancer ${label} sur ${launchTarget(subject)} ?`;

/** Valeurs envoyées par le lancement direct, une ligne `nom = valeur` chacune : au plus 4 lignes, valeur tronquée à 80 caractères. */
export function launchParamLines(params: Record<string, string>, maxLines = 4, maxValue = 80): string[] {
  const entries = Object.entries(params);
  const lines = entries.slice(0, maxLines).map(([name, value]) => {
    // Aperçu sur une ligne : espaces et sauts aplatis ; coupe par caractère, jamais au milieu d'une paire de substitution.
    const chars = Array.from(value.replace(/\s+/gu, ' ').trim());
    return `${name} = ${chars.length > maxValue ? `${chars.slice(0, maxValue - 1).join('')}…` : chars.join('')}`;
  });
  if (entries.length > maxLines) lines.push(`… et ${entries.length - maxLines} autre${entries.length - maxLines > 1 ? 's' : ''}`);
  return lines;
}

/** Ce qu'un refus du serveur dit à l'écran : le texte, le run en cours à ouvrir (doublon), le formulaire prérempli à ouvrir (400). */
export interface StepFailure {
  message: string;
  runId: string | null;
  form: boolean;
}

/** Forme minimale d'une `ApiError` (le modèle reste sans dépendance au DOM ni à la classe). */
export interface FailureLike {
  status: number;
  message: string;
  runId?: string | null;
  reason?: string | null;
  code?: string | null;
}

/**
 * Décide de l'issue d'un refus (point de revue 5). Lancement direct ou Rejouer : un 400 affiche l'erreur et un lien vers le formulaire prérempli, un
 * 409 de doublon mène au run en cours, un 409 de précondition en dit la raison. Une marque : le message du serveur tel quel.
 */
export function describeStepFailure(err: FailureLike, context: 'launch' | 'replay' | 'mark'): StepFailure {
  const runId = err.runId ?? null;
  if (context !== 'mark') {
    if (err.status === 409 && runId !== null) return { message: 'Un run identique tourne déjà.', runId, form: false };
    if (err.status === 409 && err.reason) {
      return { message: `${context === 'launch' ? 'Lancement' : 'Rejouer'} impossible : ${err.reason.replace(/[.\s]+$/u, '')}.`, runId: null, form: false };
    }
    if (err.status === 400) return { message: `Paramètres refusés : ${err.message}`, runId: null, form: true };
  }
  if (context === 'mark' && err.code === 'cli-refused' && err.reason) {
    return { message: `Marquage impossible : ${err.reason.replace(/[.\s]+$/u, '')}.`, runId: null, form: false };
  }
  return { message: err.message, runId: err.status === 409 ? runId : null, form: false };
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
  const params = Object.fromEntries(Object.entries(step.params).filter(([name]) => declared.includes(name)));
  const fromManifest = (step.declared ?? []).filter((name) => Object.hasOwn(params, name));
  return { stepId: step.stepId, params, ...(fromManifest.length > 0 && { declared: fromManifest }) };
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

// ---------- Repère « Vous êtes ici » au-dessus de la frise (#131) ----------

/** Où en est le sujet : l'étape principale, sinon une étape dont un run tourne, sinon le repère (comme `currentStepOf` du serveur). */
export interface HereStep {
  step: TimelineStep;
  via: 'principal' | 'en-cours' | 'repere';
}

export function hereOf(steps: readonly TimelineStep[], next: TimelineNext): HereStep | null {
  const byId = (id: string): TimelineStep | undefined => steps.find((step) => step.id === id);
  const principal = next.principal ? byId(next.principal.stepId) : undefined;
  if (principal) return { step: principal, via: 'principal' };
  const running = steps.find((step) => next.running.includes(step.id));
  if (running) return { step: running, via: 'en-cours' };
  const anchor = next.anchor ? byId(next.anchor.stepId) : undefined;
  return anchor ? { step: anchor, via: 'repere' } : null;
}

/** Après un jalon : la première étape suivante qui lance une action et reste à faire ou à reprendre ; null sinon. */
export function nextActionAfter(steps: readonly TimelineStep[], here: TimelineStep): TimelineStep | null {
  if (here.kind !== 'jalon') return null;
  const at = steps.indexOf(here);
  return steps.slice(at + 1).find((step) => step.kind === 'action' && (step.state === 'a-faire' || step.state === 'a-reprendre')) ?? null;
}

// ---------- « Proposer depuis Notion » replié (#131) ----------

/** Ligne repliée de la to-do Notion : « 23 lignes de la roadmap Notion dont vous êtes Owner : 6 Now, 5 Next, 2 Later, 10 sans horizon ». */
export function notionFoldSummary(lanes: readonly { label: string; items: readonly unknown[] }[], truncated: boolean): string {
  const total = lanes.reduce((sum, lane) => sum + lane.items.length, 0);
  const split = lanes.filter((lane) => lane.items.length > 0).map((lane) => `${lane.items.length} ${lane.label === 'Sans horizon' ? 'sans horizon' : lane.label}`);
  const head = `${total}${truncated ? '+' : ''} ${total > 1 ? 'lignes' : 'ligne'} de la roadmap Notion dont vous êtes Owner`;
  return split.length > 0 ? `${head} : ${split.join(', ')}` : head;
}
