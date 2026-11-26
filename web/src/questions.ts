// Modèle de l'écran de réponse aux questions d'un CR A_REPONDRE (#29) : logique pure, sans React.
// L'état se reconstruit depuis la vue serveur ; `toPayload` ne produit que ce que `validateAnswers` (serveur) accepte.

import type {
  Answer, AnswerState, AnswersFile, PreviousSend, Question, QuestionState, QuestionType, QuestionsView, RunDetail, TargetView,
} from './api.ts';

export interface Entry extends Answer {
  touched: boolean;
  inherited: { from: string; at: string } | null;
}

/** Ce que le modèle retient d'une question répondable pour valider et réagir aux touches. */
export interface QuestionInfo {
  type: QuestionType;
  options: string[];
  recommended: string[];
}

export interface QuestionsState {
  /** Ids des questions répondables, dans l'ordre d'affichage (les questions invalides en sont absentes). */
  order: string[];
  current: number;
  recap: boolean;
  entries: Record<string, Entry>;
  note: string;
  info: Record<string, QuestionInfo>;
}

export type QuestionsAction =
  | { type: 'choose'; id: string; option: string }
  | { type: 'other'; id: string; text: string }
  | { type: 'text'; id: string; text: string }
  | { type: 'comment'; id: string; text: string }
  | { type: 'state'; id: string; state: AnswerState }
  | { type: 'confirm' }
  | { type: 'go'; index: number } | { type: 'next' } | { type: 'prev' } | { type: 'recap' }
  | { type: 'acceptAll' }
  | { type: 'note'; text: string };

function fromAnswer(answer: Answer, inherited: Entry['inherited']): Entry {
  const entry: Entry = { state: answer.state, touched: true, inherited };
  if (answer.choice !== undefined) entry.choice = [...answer.choice];
  if (answer.other !== undefined) entry.other = answer.other;
  if (answer.text !== undefined) entry.text = answer.text;
  if (answer.comment !== undefined) entry.comment = answer.comment;
  return entry;
}

/**
 * Entrée de brouillon faite d'un commentaire seul (`plus-tard` + commentaire, rien d'autre) : la forme que
 * `toDraftPayload` donne à une question non touchée qui porte un commentaire. Relue, elle reste non touchée.
 * Limite connue : un « Plus tard » explicite avec commentaire a la même forme et revient donc ouvert ; ce qui part
 * est identique (`plus-tard` + commentaire).
 */
function isCommentOnly(answer: Answer): answer is Answer & { comment: string } {
  return answer.state === 'plus-tard' && answer.choice === undefined && answer.other === undefined && answer.text === undefined
    && answer.comment !== undefined && answer.comment.trim() !== '';
}

/**
 * Réponse héritée reprise telle quelle : pas `plus-tard` (l'agent repose la question, elle repart ouverte) et encore
 * conforme à la question actuelle (options, type, recommandation). Sinon la question repart ouverte, commentaire gardé.
 */
function inheritedFits(answer: Answer, question: Question): boolean {
  if (answer.state === 'plus-tard') return false;
  if (answer.state === 'hypothese') return true;
  if (answer.state === 'reco') return question.recommended.length > 0 && question.type !== 'libre';
  if (question.type === 'libre') return answer.choice === undefined && answer.other === undefined && filled(answer.text);
  if (answer.text !== undefined) return false;
  const choice = answer.choice ?? [];
  if (!choice.every((id) => question.options.some((option) => option.id === id))) return false;
  if (question.type === 'unique' && choice.length > 1) return false;
  return choice.length > 0 || filled(answer.other);
}

export function initialState(
  view: QuestionsView,
  draft: AnswersFile | null,
  inherited: Record<string, Answer & { from: string; at: string }>,
): QuestionsState {
  const order: string[] = [];
  const info: Record<string, QuestionInfo> = {};
  const entries: Record<string, Entry> = {};
  for (const question of view.items) {
    if (question.issue !== null) continue;
    order.push(question.id);
    info[question.id] = { type: question.type, options: question.options.map((o) => o.id), recommended: [...question.recommended] };
    const saved = draft !== null && Object.hasOwn(draft.answers, question.id) ? draft.answers[question.id] : undefined;
    const heir = Object.hasOwn(inherited, question.id) ? inherited[question.id] : undefined;
    const fresh: Entry = question.recommended.length > 0 && question.type !== 'libre'
      ? { state: 'answered', choice: [...question.recommended], touched: false, inherited: null }
      : { state: 'plus-tard', touched: false, inherited: null };
    if (saved !== undefined && isCommentOnly(saved)) entries[question.id] = { ...fresh, comment: saved.comment };
    else if (saved !== undefined) entries[question.id] = fromAnswer(saved, null);
    else if (heir !== undefined && inheritedFits(heir, question)) entries[question.id] = fromAnswer(heir, { from: heir.from, at: heir.at });
    else if (heir !== undefined && filled(heir.comment)) entries[question.id] = { ...fresh, comment: heir.comment };
    else entries[question.id] = fresh;
  }
  return { order, current: 0, recap: false, entries, note: draft?.note ?? '', info };
}

function withEntry(state: QuestionsState, id: string, change: (entry: Entry) => Entry): QuestionsState {
  if (!Object.hasOwn(state.entries, id)) return state;
  return { ...state, entries: { ...state.entries, [id]: change(state.entries[id]) } };
}

function advance(state: QuestionsState): QuestionsState {
  if (state.current < state.order.length - 1) return { ...state, current: state.current + 1 };
  return { ...state, recap: true };
}

function omit(entry: Entry, ...keys: ('choice' | 'other' | 'text' | 'comment')[]): Entry {
  const copy = { ...entry };
  for (const key of keys) delete copy[key];
  return copy;
}

export function reduce(state: QuestionsState, action: QuestionsAction): QuestionsState {
  switch (action.type) {
    case 'choose': {
      const spec = Object.hasOwn(state.info, action.id) ? state.info[action.id] : undefined;
      if (spec === undefined || spec.type === 'libre') return state;
      return withEntry(state, action.id, (entry) => {
        const had = entry.choice ?? [];
        if (spec.type === 'unique') return { ...omit(entry, 'other'), state: 'answered', choice: [action.option], touched: true };
        const choice = had.includes(action.option) ? had.filter((id) => id !== action.option) : [...had, action.option];
        return { ...entry, state: 'answered', choice, touched: true };
      });
    }
    case 'other': {
      const spec = Object.hasOwn(state.info, action.id) ? state.info[action.id] : undefined;
      if (spec === undefined || spec.type === 'libre') return state;
      return withEntry(state, action.id, (entry) => {
        const base = action.text === '' ? omit(entry, 'other') : { ...entry, other: action.text };
        // Un « Autre » fait d'espaces ne vaut pas réponse (`payloadOf` l'écarte) : il ne retire pas le choix coché.
        const cleared = spec.type === 'unique' && action.text.trim() !== '' ? omit(base, 'choice') : base;
        return { ...cleared, state: 'answered', touched: true };
      });
    }
    case 'text': {
      const spec = Object.hasOwn(state.info, action.id) ? state.info[action.id] : undefined;
      if (spec === undefined || spec.type !== 'libre') return state;
      return withEntry(state, action.id, (entry) => ({ ...entry, state: 'answered', text: action.text, touched: true }));
    }
    // Un commentaire seul ne valide rien : ni l'état ni `touched` ne bougent (une question non touchée part en
    // `plus-tard` avec son commentaire). `toDraftPayload` le garde quand même dans le brouillon.
    case 'comment':
      return withEntry(state, action.id, (entry) => (action.text === '' ? omit(entry, 'comment') : { ...entry, comment: action.text }));
    case 'state': {
      const spec = Object.hasOwn(state.info, action.id) ? state.info[action.id] : undefined;
      if (spec === undefined) return state;
      if (action.state === 'reco' && spec.recommended.length === 0) return state;
      const marked = withEntry(state, action.id, (entry) => ({ ...entry, state: action.state, touched: true }));
      return action.state === 'answered' ? marked : advance(marked);
    }
    // Entrée, « Suivante », « Récapitulatif » et → : passer à la suivante valide la recommandation cochée d'une question non
    // touchée (ce que l'écran montre est ce qui part). Revenir (`prev`), sauter (`go`) ou ouvrir le récap (`recap`) ne valident rien.
    case 'confirm':
    case 'next': {
      const id = state.order[state.current];
      if (id === undefined) return { ...state, recap: true };
      const entry = state.entries[id];
      const spec = state.info[id];
      let next = state;
      if (!entry.touched && spec.recommended.length > 0 && spec.type !== 'libre') {
        next = withEntry(state, id, (e) => ({ ...e, state: 'answered', choice: [...spec.recommended], touched: true }));
      }
      return advance(next);
    }
    case 'go':
      if (!Number.isInteger(action.index) || action.index < 0 || action.index >= state.order.length) return state;
      return { ...state, current: action.index, recap: false };
    case 'recap':
      return { ...state, recap: true };
    case 'prev':
      if (state.recap) return { ...state, recap: false };
      return { ...state, current: Math.max(0, state.current - 1) };
    case 'acceptAll': {
      const entries = { ...state.entries };
      for (const id of state.order) {
        if (entries[id].touched || state.info[id].recommended.length === 0) continue;
        entries[id] = { ...entries[id], state: 'reco', touched: true };
      }
      return { ...state, entries, recap: true };
    }
    case 'note':
      return { ...state, note: action.text };
  }
}

export function keyAction(key: string, state: QuestionsState, view: QuestionsView): QuestionsAction | null {
  if (state.recap) return null;
  if (key === 'Enter') return { type: 'confirm' };
  if (key === 'ArrowLeft') return { type: 'prev' };
  if (key === 'ArrowRight') return { type: 'next' };
  if (/^[1-9]$/.test(key)) {
    const id = state.order[state.current];
    const question = view.items.find((item) => item.id === id);
    if (question === undefined || question.type === 'libre') return null;
    const option = question.options[Number(key) - 1];
    return option === undefined ? null : { type: 'choose', id: question.id, option: option.id };
  }
  return null;
}

function filled(value: string | undefined): value is string {
  return value !== undefined && value.trim() !== '';
}

/** Réponse envoyable pour une entrée, ou `plus-tard` quand elle ne passerait pas la validation du serveur. */
function payloadOf(entry: Entry, spec: QuestionInfo): Answer {
  const comment = filled(entry.comment) ? { comment: entry.comment } : {};
  const later: Answer = { state: 'plus-tard', ...comment };
  if (!entry.touched) return later;
  if (entry.state === 'hypothese' || entry.state === 'plus-tard') return { state: entry.state, ...comment };
  if (entry.state === 'reco') return spec.recommended.length > 0 ? { state: 'reco', ...comment } : later;
  if (spec.type === 'libre') return filled(entry.text) ? { state: 'answered', text: entry.text, ...comment } : later;
  const seen = (entry.choice ?? []).filter((id, rank, all) => spec.options.includes(id) && all.indexOf(id) === rank);
  const choice = spec.type === 'unique' ? seen.slice(0, 1) : seen;
  const other = filled(entry.other) ? { other: entry.other } : {};
  if (choice.length === 0 && !filled(entry.other)) return later;
  return { state: 'answered', ...(choice.length > 0 ? { choice } : {}), ...other, ...comment };
}

export function toPayload(state: QuestionsState): { answers: Record<string, Answer>; note: string } {
  const answers: Record<string, Answer> = {};
  for (const id of state.order) answers[id] = payloadOf(state.entries[id], state.info[id]);
  return { answers, note: state.note };
}

/**
 * Charge utile du brouillon (PUT) : les questions qu'Arnaud a touchées, plus celles qui portent un commentaire, mises
 * en forme comme `toPayload` (une non touchée commentée : `plus-tard` + commentaire). Une question absente, ou commentée
 * sans être touchée, reste « non touchée » au rechargement : `initialState` lui remet sa recommandation.
 */
export function toDraftPayload(state: QuestionsState): { answers: Record<string, Answer>; note: string } {
  const answers: Record<string, Answer> = {};
  for (const id of state.order) {
    const entry = state.entries[id];
    if (entry.touched || filled(entry.comment)) answers[id] = payloadOf(entry, state.info[id]);
  }
  return { answers, note: state.note };
}

/** Questions sans réponse explicite ni état choisi. */
export function openCount(state: QuestionsState): number {
  return state.order.filter((id) => !state.entries[id].touched).length;
}

/**
 * Vue du panneau des questions : `shown` est la vue figée que la saisie lit (pas de saut d'écran quand le serveur renvoie
 * une nouvelle vue), `generation` la clé de la saisie (la changer la remonte), `formOpen` si la saisie est montée.
 */
export interface PanelSync {
  shown: QuestionsView | null;
  generation: number;
  formOpen: boolean;
}

export const EMPTY_PANEL: PanelSync = { shown: null, generation: 0, formOpen: false };

/** Saisie montée : la vue figée a une question exploitable et le serveur dit l'envoi possible. */
const formOpenOf = (shown: QuestionsView, live: QuestionsView): boolean =>
  shown.items.some((item) => item.issue === null) && live.answerable?.ok === true;

/**
 * Accorde la vue figée à la vue fraîche `live` ; rend `prev` (même objet) quand rien ne change. Première vue : elle est
 * figée. Saisie fermée (classement posé, envoi devenu impossible) puis rouverte (classement annulé) : la saisie a été
 * démontée et son dernier brouillon enregistré, elle repart donc de la vue fraîche (nouvelle génération), jamais de la
 * vue figée dont le brouillon date de l'ouverture de la page.
 */
export function syncPanel(prev: PanelSync, live: QuestionsView | null): PanelSync {
  if (live === null) return prev;
  if (prev.shown === null) return { shown: live, generation: prev.generation, formOpen: formOpenOf(live, live) };
  const open = formOpenOf(prev.shown, live);
  if (open === prev.formOpen) return prev;
  if (!open) return { ...prev, formOpen: false };
  return { shown: live, generation: prev.generation + 1, formOpen: formOpenOf(live, live) };
}

/** « Recharger » (questions changées) : la vue fraîche devient la vue figée, la saisie est remontée. */
export function adoptPanel(prev: PanelSync, live: QuestionsView): PanelSync {
  return { shown: live, generation: prev.generation + 1, formOpen: formOpenOf(live, live) };
}

/** Envois antérieurs montrés : 3 au plus. */
export const SHOWN_PREVIOUS_SENDS = 3;

/**
 * Envois antérieurs à montrer, le plus récent d'abord (3 au plus) : `previousSends` du fichier, plus son envoi courant
 * quand la saisie est rouverte (`reopened` : la suite a fini en ECHEC, TIMEOUT ou ARRETE et aucun brouillon ne l'a encore
 * rangé dans la liste). En lecture seule, l'envoi courant a sa propre ligne « Réponses envoyées ».
 */
export function earlierSends(draft: AnswersFile | null, reopened: boolean): PreviousSend[] {
  if (draft === null) return [];
  const sends = [...(draft.previousSends ?? [])];
  if (reopened && draft.sentAt) sends.push({ sentAt: draft.sentAt, childRunId: draft.childRunId });
  return sends.reverse().slice(0, SHOWN_PREVIOUS_SENDS);
}

// ---------------------------------------------------------------------------------------------------------------
// Envoi des questions à une autre action (#30, ADR-0031) : logique pure des écrans « Envoyer à… », du verrou de
// l'origine, des questions traitées et de « Valider la révision ». Le serveur fait foi ; ces fonctions ne font que lire
// le détail d'un run (données non fiables : texte brut, jamais interprété).

const sentenceOf = (text: string): string => text.replace(/[.\s]+$/u, '');

/**
 * Vue sans les questions qu'une révision validée a traitées (`questionStates`) : la saisie, le récapitulatif et la
 * charge utile ne portent que ce qui reste à répondre, comme `withoutTreated` du serveur. L'empreinte reste celle des
 * questions affichées : elle lie les réponses à ce que le serveur a servi.
 */
export function withoutTreated(view: QuestionsView, states: Record<string, QuestionState> | undefined): QuestionsView {
  if (states === undefined) return view;
  const items = view.items.filter((item) => !(Object.hasOwn(states, item.id) && states[item.id].state === 'treated'));
  return items.length === view.items.length ? view : { ...view, items };
}

/**
 * Rang d'affichage de chaque question exploitable dans la liste complète : une question reste « Q4 » quand les trois
 * premières sont fermées par une révision. `total` : leur nombre. Sans question fermée, le rang est la position.
 */
export function ranksOf(view: QuestionsView): { ranks: Record<string, number>; total: number } {
  const ranks: Record<string, number> = {};
  let total = 0;
  for (const item of view.items) {
    if (item.issue !== null) continue;
    total += 1;
    ranks[item.id] = total;
  }
  return { ranks, total };
}

export interface ClosedQuestion {
  id: string;
  /** Rang dans la liste complète. */
  rank: number;
  text: string;
  summary: string;
  targetRunId: string | null;
}

/** Questions fermées par une révision validée, dans l'ordre du compte rendu : texte, résumé du livrable, run qui les a traitées. */
export function closedQuestions(run: Pick<RunDetail, 'questions' | 'questionStates'>): ClosedQuestion[] {
  const states = run.questionStates ?? {};
  const view = run.questions;
  if (!view) return [];
  const { ranks } = ranksOf(view);
  const result: ClosedQuestion[] = [];
  for (const item of view.items) {
    const state = Object.hasOwn(states, item.id) ? states[item.id] : undefined;
    if (item.issue !== null || state === undefined || state.state !== 'treated') continue;
    result.push({ id: item.id, rank: ranks[item.id], text: item.text, summary: state.summary ?? '', targetRunId: state.targetRunId ?? null });
  }
  return result;
}

/** Id de la cible qui n'a pas traité cette question (repère « Envoyée à …, non traitée »), sinon null. */
export function untreatedTarget(run: Pick<RunDetail, 'questionStates'>, id: string): string | null {
  const states = run.questionStates;
  if (!states || !Object.hasOwn(states, id)) return null;
  const state = states[id];
  return state.state === 'untreated' ? (state.targetRunId ?? null) : null;
}

export interface SendHistoryLine {
  rootId: string;
  createdAt: string;
  state: 'validated' | 'reopened';
  /** Questions de l'envoi que la révision a fermées. */
  closed: number;
  /** Questions de l'envoi revenues à répondre. */
  back: number;
}

/**
 * Envois finis de l'origine (validés ou rouverts), du plus récent au plus ancien, 3 au plus : l'histoire d'après
 * validation tient en une ligne (motif des envois précédents de #29). Un envoi en cours ou à valider a son bandeau.
 */
export function sendHistory(run: Pick<RunDetail, 'sends' | 'questionStates'>): SendHistoryLine[] {
  const states = run.questionStates ?? {};
  const lines: SendHistoryLine[] = [];
  for (const send of run.sends ?? []) {
    if (send.state !== 'validated' && send.state !== 'reopened') continue;
    const closed = send.state === 'validated'
      ? send.sentIds.filter((id) => Object.hasOwn(states, id) && states[id].state === 'treated' && states[id].targetRunId === send.rootId).length
      : 0;
    lines.push({ rootId: send.rootId, createdAt: send.createdAt, state: send.state, closed, back: send.sentIds.length - closed });
  }
  return lines.reverse().slice(0, SHOWN_PREVIOUS_SENDS);
}

export type SendAvailability =
  | { kind: 'hidden' }
  /** Bouton grisé : la raison s'écrit après « est indisponible : » ; `runId` (verrou) la termine par un lien vers la cible. */
  | { kind: 'off'; reason: string; runId: string | null }
  | { kind: 'ready'; compatible: { id: string; label: string }[]; count: number; withDraft: number; total: number; label: string };

/**
 * « Envoyer à… » sur un run final (D58) : absent sans question exploitable lue dans le meta.json (les anciens runs, dont les
 * questions viennent du CR, ne s'envoient pas) ; grisé avec sa raison écrite quand une condition manque (verrou, aucune
 * action compatible, rien d'ouvert) ; prêt sinon, avec le nombre de questions ouvertes quand une révision en a déjà fermé.
 */
export function sendAvailability(run: Pick<RunDetail, 'questions' | 'send'>): SendAvailability {
  const view = run.questions;
  const send = run.send;
  if (!view || view.origin !== 'meta' || send === undefined) return { kind: 'hidden' };
  const total = view.items.filter((item) => item.issue === null).length;
  if (total === 0) return { kind: 'hidden' };
  if (send.lock.locked) {
    const target = send.lock.targetRunId;
    if (target === null) return { kind: 'off', reason: 'les questions sont envoyées : valider ou classer la révision d’abord', runId: null };
    return { kind: 'off', reason: `les questions sont ${send.lock.state === 'running' ? 'en révision' : 'en attente de validation'} dans`, runId: target };
  }
  // Origine classée sans réponse ou réponses déjà parties : le serveur rendrait 409, le bouton est grisé avec sa raison.
  if (send.unavailable) return { kind: 'off', reason: send.unavailable.reason, runId: null };
  if (send.compatible.length === 0) {
    return { kind: 'off', reason: 'aucune action du registre ne reçoit de questions (paramètre de type questions)', runId: null };
  }
  if (send.preview === null) return { kind: 'off', reason: 'aucune question ouverte à envoyer', runId: null };
  const { count, withDraft } = send.preview;
  const label = count < total ? `Envoyer à… (${count} ${count > 1 ? 'ouvertes' : 'ouverte'})` : 'Envoyer à…';
  return { kind: 'ready', compatible: send.compatible, count, withDraft, total, label };
}

/** Ids des questions qui partiraient (ouvertes ou non traitées), dans l'ordre du compte rendu. */
export function openIdsToSend(run: Pick<RunDetail, 'questions' | 'questionStates'>): string[] {
  const states = run.questionStates ?? {};
  return (run.questions?.items ?? [])
    .filter((item) => {
      if (item.issue !== null) return false;
      const kind = Object.hasOwn(states, item.id) ? states[item.id].state : 'open';
      return kind === 'open' || kind === 'untreated';
    })
    .map((item) => item.id);
}

export interface DraftLine {
  kind: 'answered' | 'open';
  text: string;
  comment: string | null;
}

/**
 * Ce qui part pour une question, lu dans le brouillon enregistré : « Brouillon : … », ou « Sans réponse : l'agent proposera une
 * réponse sourcée » (une réponse sans contenu exploitable ou remise à plus tard vaut absence de réponse, comme dans le texte composé).
 */
export function draftLine(question: Question, answer: Answer | null): DraftLine {
  const comment = answer !== null && filled(answer.comment) ? answer.comment : null;
  const open: DraftLine = { kind: 'open', text: 'Sans réponse : l’agent proposera une réponse sourcée', comment };
  if (answer === null || answer.state === 'plus-tard') return open;
  const labelOf = (id: string): string => {
    const option = question.options.find((item) => item.id === id);
    return option ? `${option.id}. ${option.label}` : id;
  };
  const done = (text: string): DraftLine => ({ kind: 'answered', text: `Brouillon : ${text}`, comment });
  if (answer.state === 'hypothese') return done('l’agent avance avec une hypothèse');
  if (answer.state === 'reco') return question.recommended.length > 0 ? done(`recommandation reprise (${question.recommended.map(labelOf).join(' ; ')})`) : open;
  if (question.type === 'libre') return filled(answer.text) ? done(answer.text) : open;
  const parts = (answer.choice ?? []).filter((id) => question.options.some((option) => option.id === id)).map(labelOf);
  if (filled(answer.other)) parts.push(`Autre : ${answer.other}`);
  return parts.length > 0 ? done(parts.join(' ; ')) : open;
}

export type TargetDecision =
  | { kind: 'todo' }
  | { kind: 'accepted'; at: string | null }
  | { kind: 'refused'; at: string | null };

/** Marque de décision relue de `marks.json` (modifiable) : `accepted` ou `refused` avec une date lisible ; null sinon. */
export function readDecisionMark(marks: RunDetail['marks'] | undefined): { outcome: 'accepted' | 'refused'; at: string } | null {
  const mark = marks?.decision;
  if (typeof mark !== 'object' || mark === null) return null;
  const { outcome, at } = mark as { outcome?: unknown; at?: unknown };
  if ((outcome !== 'accepted' && outcome !== 'refused') || typeof at !== 'string' || Number.isNaN(Date.parse(at))) return null;
  return { outcome, at };
}

/**
 * Décision prise sur la révision : validée (état de l'envoi), ou classée (marque, ou refus que le serveur signale). La
 * date vient de la marque de la racine : sur une suite de la chaîne, la décision se lit sans date.
 */
export function targetDecision(run: Pick<RunDetail, 'id' | 'target' | 'marks'>): TargetDecision {
  const target = run.target;
  if (!target) return { kind: 'todo' };
  const mark = target.rootRunId === run.id ? readDecisionMark(run.marks) : null;
  if (target.state === 'validated' || mark?.outcome === 'accepted') return { kind: 'accepted', at: mark?.outcome === 'accepted' ? mark.at : null };
  if (mark?.outcome === 'refused' || target.validatable === 'already-decided') return { kind: 'refused', at: mark?.outcome === 'refused' ? mark.at : null };
  return { kind: 'todo' };
}

/** Raisons d'un refus de validation, en français (celles de `VALIDATION_REASONS` du serveur, qui ne les sert pas dans le détail). */
export const VALIDATION_REASONS: Record<string, string> = {
  'not-a-target': 'ce run n’est pas la cible d’un envoi de questions',
  superseded: 'un envoi plus récent existe pour ces questions : seule la dernière révision se valide',
  running: 'un run de la chaîne tourne encore',
  failed: 'le dernier run de la chaîne a échoué : relancer la révision ou la classer',
  'already-decided': 'la révision est classée : annuler le classement d’abord',
  stale: 'cet envoi ne correspond plus aux questions du run d’origine : le classer',
};

/**
 * Avertissement avant d'annuler la validation d'une révision dépassée (M4) : un envoi plus récent existe, la validation
 * annulée ne pourra plus être reposée. Null si l'annulation ne coûte rien (ou si ce n'est pas une validation).
 */
export function cancelAcceptanceWarning(target: Pick<TargetView, 'superseded'>, decision: TargetDecision): string | null {
  if (decision.kind !== 'accepted' || target.superseded !== true) return null;
  return 'Cette révision ne pourra plus être validée : un envoi plus récent existe.';
}

export interface DecisionButtons {
  /** Raison écrite de « Valider la révision » grisé ; null s'il est possible. */
  validateReason: string | null;
  /** Raison écrite de « Classer » grisé ; null s'il est possible. */
  classifyReason: string | null;
}

/** Disponibilité de « Valider la révision » et de « Classer » pour une décision encore à prendre. */
export function decisionButtons(target: TargetView): DecisionButtons {
  const code = target.validatable;
  const validateReason = code === true ? null : sentenceOf(Object.hasOwn(VALIDATION_REASONS, code) ? VALIDATION_REASONS[code] : code);
  // Classer n'est refusé que par une chaîne qui tourne ; une révision remplacée ou en échec peut toujours se classer.
  const classifyReason = code === 'running' ? sentenceOf(VALIDATION_REASONS.running) : null;
  return { validateReason, classifyReason };
}

/**
 * Questions envoyées par la racine de la cible, lues dans son `questionsFrom` (meta.json, donnée modifiable : revalidée) ;
 * null sur une suite de la chaîne, qui n'a pas le lien.
 */
export function sentIdsOf(meta: Record<string, unknown> | null): string[] | null {
  const from = meta?.questionsFrom;
  if (typeof from !== 'object' || from === null) return null;
  const { ids } = from as { ids?: unknown };
  if (!Array.isArray(ids) || !ids.every((id) => typeof id === 'string')) return null;
  return [...new Set(ids as string[])];
}

/**
 * Valeur du paramètre `questions` d'une cible (jusqu'à 64 Ko de texte composé) résumée pour la fiche : « 6 questions de
 * <run d'origine> (5,8 Ko) », jamais le texte entier. Les autres paramètres, et un run sans paramètre de ce type, restent tels quels.
 */
export function dropQuestionsParam(
  meta: Record<string, unknown> | null, params: { name: string; value: string }[],
): { name: string; value: string }[] {
  const name = questionsParamName(meta);
  return name === null ? params : params.filter((param) => param.name !== name);
}

/** Nom du paramètre de type `questions` déclaré par l'instantané d'action du run ; null sans. */
function questionsParamName(meta: Record<string, unknown> | null): string | null {
  const list = (meta?.action as { params?: unknown } | null | undefined)?.params;
  const declared = Array.isArray(list) ? list.find((param) => (param as { type?: unknown } | null)?.type === 'questions') : undefined;
  const name = (declared as { name?: unknown } | undefined)?.name;
  return typeof name === 'string' ? name : null;
}

export function summarizeQuestionsParam(
  meta: Record<string, unknown> | null, params: { name: string; value: string }[],
): { name: string; value: string }[] {
  const name = questionsParamName(meta);
  if (name === null) return params;
  const ids = sentIdsOf(meta);
  const from = meta?.questionsFrom as { runId?: unknown } | null | undefined;
  const runId = typeof from?.runId === 'string' ? from.runId : null;
  return params.map((param) => {
    if (param.name !== name) return param;
    const kb = `${(new TextEncoder().encode(param.value).length / 1024).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} Ko`;
    const what = ids !== null && runId !== null ? `${ids.length} ${ids.length > 1 ? 'questions' : 'question'} de ${runId}` : 'questions d’un autre run';
    return { name: param.name, value: `${what} (${kb})` };
  });
}

/** Erreur de l'API vue de loin : `ApiError` convient, un objet de test aussi. */
export interface ErrorLike {
  status: number;
  message: string;
  code: string | null;
  reason: string | null;
  runId: string | null;
}

const isErrorLike = (err: unknown): err is ErrorLike =>
  typeof err === 'object' && err !== null && typeof (err as { status?: unknown }).status === 'number' && typeof (err as { message?: unknown }).message === 'string';

/** Raisons par code des refus 409 de l'envoi, quand le serveur n'en donne pas. */
const SEND_REASONS: Record<string, string> = {
  locked: 'ces questions sont déjà envoyées à une révision : la valider ou la classer d’abord',
  sent: 'ces questions sont déjà envoyées à une révision : la valider ou la classer d’abord',
  'not-final': 'ce run n’est pas fini',
  refused: 'les questions sont classées sans réponse : annuler le classement d’abord',
  'already-answered': 'ces réponses sont déjà envoyées : une suite est en cours ou terminée',
  'no-question': 'aucune question ouverte à envoyer',
  'answers-unreadable': 'reponses.json illisible : le supprimer ou le corriger avant d’envoyer',
  busy: 'un envoi ou une réponse de ce run est déjà en cours : réessayer dans un instant',
  'cli-refused': 'le lancement a été refusé',
};

export interface SendFailure {
  message: string;
  /** Envoi identique déjà en cours : lien vers lui. */
  runId: string | null;
}

/** Message d'un envoi refusé (« Envoyer à… »), en français, pour chaque code et statut de l'API. */
export function describeSendError(err: unknown): SendFailure {
  if (!isErrorLike(err)) return { message: err instanceof Error ? err.message : String(err), runId: null };
  const { status, code, reason } = err;
  if (status === 409 && err.runId) return { message: 'Un envoi identique tourne déjà.', runId: err.runId };
  if (status === 409 && code === 'questions-changed') {
    return { message: 'Les questions de ce run ont changé depuis leur affichage : le détail est relu, vérifier puis renvoyer.', runId: null };
  }
  if (status === 409) {
    const why = reason ?? (code !== null && Object.hasOwn(SEND_REASONS, code) ? SEND_REASONS[code] : err.message);
    return { message: `Envoi impossible : ${sentenceOf(why)}.`, runId: null };
  }
  if (status === 413) return { message: `Envoi impossible : ${sentenceOf(reason ?? 'le texte à envoyer est trop long')}.`, runId: null };
  if (status === 429) return { message: `Trop de runs en cours : ${sentenceOf(err.message)}. Réessayer dans un instant.`, runId: null };
  if (status === 503) return { message: `Lancement indisponible : ${sentenceOf(err.message)}. Réessayer dans un instant.`, runId: null };
  return { message: err.message, runId: null };
}

/** Message d'un refus de « Valider la révision », « Classer » ou « Annuler », en français. */
export function describeDecisionError(err: unknown, kind: 'accept' | 'classify' | 'cancel'): string {
  const verb = kind === 'accept' ? 'Validation' : kind === 'classify' ? 'Classement' : 'Annulation';
  if (!isErrorLike(err)) return `${verb} impossible : ${sentenceOf(err instanceof Error ? err.message : String(err))}.`;
  const { code } = err;
  const known = code !== null && Object.hasOwn(VALIDATION_REASONS, code) ? VALIDATION_REASONS[code] : null;
  const why = err.reason ?? known ?? err.message;
  return `${verb} impossible : ${sentenceOf(why)}.`;
}
