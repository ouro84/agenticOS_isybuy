// Modèle de l'écran de réponse aux questions d'un CR A_REPONDRE (#29) : logique pure, sans React.
// L'état se reconstruit depuis la vue serveur ; `toPayload` ne produit que ce que `validateAnswers` (serveur) accepte.

import type { Answer, AnswerState, AnswersFile, PreviousSend, Question, QuestionType, QuestionsView } from './api.ts';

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
  | { type: 'go'; index: number } | { type: 'next' } | { type: 'prev' }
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
    case 'confirm': {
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
    case 'next':
      return advance(state);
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
