// Modèle du formulaire de lancement (#202, W5) : état + réducteur purs, sans React, sur le modèle de questions.ts.
// Couvre le choix du sujet, le pré-remplissage d'un run rejoué (`?from=`), les paramètres retirés par le registre relu à
// chaud, la validation et le corps du lancement. Les lectures réseau, le focus et l'envoi restent dans le composant.
//
// Priorité entre run rejoué et sujet choisi (comportement d'origine, figé par test/launch-form-model.test.ts) :
// - `?sujet=` demande un sujet : `picked` vaut vrai dès l'ouverture, le sujet du run rejoué n'est jamais présélectionné ;
// - sans `?sujet=`, le sujet explicite du run rejoué est demandé (`wanted`) tant que rien n'a été choisi ;
// - un choix (adresse, run rejoué résolu, menu) pose `picked` : un run rejoué qui arrive plus tard ne présélectionne rien ;
// - les valeurs d'un run rejoué sont verrouillées (`locked`) : un sujet choisi automatiquement ne les remplace pas ; un choix
//   explicite dans le menu (`user`) les déverrouille et l'emporte.

import type { ActionSummary, LaunchRunOptions, SubjectItem, SubjectPrefill } from './api.ts';
import { matchesPattern } from './launch.ts';
import { piecesPayload } from './launchPiecesModel.ts';
import type { ModelChoice } from './modelLabel.ts';
import { applyProposal, proposalFor, sameProposal } from './subjectModel.ts';

export type Param = ActionSummary['params'][number];

/** Forme d'un id de run AgenticOS (même règle que le serveur) : un nom de dossier seul. */
export const RUN_ID = /^(?!\.)[^\\/:\u0000-\u001f\u007f]{1,200}$/;

/** Forme d'un id de sujet (même règle que le serveur, SUBJECT_ID_PATTERN). */
export const SUBJECT_ID = /^[a-z0-9][a-z0-9-]{0,63}$/;

/** Sujet demandé par l'adresse (`?sujet=`) ; null si absent ou hors motif. */
export function askedSubject(search: string): string | null {
  const asked = new URLSearchParams(search).get('sujet');
  return asked && SUBJECT_ID.test(asked) ? asked : null;
}

/** Run rejoué demandé par l'adresse (`?from=`) ; null si absent ou hors motif. */
export function replaySource(search: string): string | null {
  const from = new URLSearchParams(search).get('from');
  return from && RUN_ID.test(from) && !from.includes('..') ? from : null;
}

/** Valeurs par défaut du manifeste, par nom de paramètre. */
export function defaultValues(params: readonly Param[]): Record<string, string> {
  return Object.fromEntries(params.map((param) => [param.name, param.default ?? '']));
}

export interface LaunchFormState {
  values: Record<string, string>;
  /** Paramètres courants, puis ceux retirés depuis l'ouverture du formulaire. */
  shownParams: Param[];
  /** Sujet choisi (id), '' sans sujet. */
  subjectId: string;
  /** Valeurs proposées par le sujet choisi (noms déclarés par l'action seulement) ; null sans sujet ou hors parcours. */
  proposed: SubjectPrefill | null;
  /** Étiquette de l'étape proposée, lue sur la page du sujet ; null en attendant. */
  stepLabel: string | null;
  /** Sujet demandé par l'adresse ou par le run rejoué, à choisir dès que la liste est lue. */
  wanted: string | null;
  /** Un sujet a déjà été choisi (adresse, run rejoué ou menu) : le sujet d'un run rejoué qui arrive plus tard n'écrase rien. */
  picked: boolean;
  /** Sujet choisi devenu clos ou disparu (titre, sinon identifiant) ; null sinon. */
  gone: string | null;
  /** Pièces du sujet cochées : vidées à chaque changement de sujet. */
  pieces: string[];
  /** Sélection du run rejoué, reprise par le bloc des pièces pour le sujet d'origine. */
  pieceOrigin: { subjectId: string; pieces: string[] } | null;
  /** Incrémenté quand le serveur refuse une pièce : le bloc relit les pièces. */
  piecesRefresh: number;
  /** Paramètres dont la valeur vient du run rejoué : le sujet ne les remplace pas, sauf choix explicite. */
  locked: ReadonlySet<string>;
  errors: Record<string, string>;
}

/** `search` : `location.search` à l'ouverture (porte `?sujet=`). */
export function initialState(params: readonly Param[], search: string): LaunchFormState {
  const wanted = askedSubject(search);
  return {
    values: defaultValues(params),
    shownParams: [...params],
    subjectId: '',
    proposed: null,
    stepLabel: null,
    wanted,
    picked: wanted !== null,
    gone: null,
    pieces: [],
    pieceOrigin: null,
    piecesRefresh: 0,
    locked: new Set<string>(),
    errors: {},
  };
}

/** Ce que le choix d'un sujet lit hors de l'état : sujets actifs, paramètres et action courants. */
export interface SubjectContext {
  active: readonly SubjectItem[];
  params: readonly Param[];
  actionId: string;
}

export type LaunchFormAction =
  /** Registre relu : paramètres courants. */
  | { type: 'params'; params: readonly Param[] }
  | { type: 'edit'; name: string; value: string }
  /** Run rejoué lu. `params` : ceux de l'ouverture ; `subject` : son sujet explicite non manquant, sinon null. */
  | { type: 'replay'; params: readonly Param[]; previous: Record<string, unknown>; subject: { id: string } | null; subjectContext: boolean; subjectPieces: unknown }
  /** Choix du sujet ; `user` : choix explicite dans le menu. */
  | ({ type: 'select'; id: string; user: boolean } & SubjectContext)
  /** La liste des sujets est lue : choisit le sujet demandé, ou dit qu'il n'est plus actif. */
  | ({ type: 'resolveWanted'; all: readonly SubjectItem[] } & SubjectContext)
  /** La liste des sujets a changé : sujet choisi disparu, ou valeurs proposées à recalculer. `all` null : liste pas encore lue. */
  | ({ type: 'subjectsChanged'; all: readonly SubjectItem[] | null } & SubjectContext)
  | { type: 'stepLabel'; label: string }
  | { type: 'pieces'; pieces: string[] }
  | { type: 'piecesRefused' }
  | { type: 'errors'; errors: Record<string, string> };

function selectSubject(state: LaunchFormState, id: string, user: boolean, ctx: SubjectContext): LaunchFormState {
  const item = id === '' ? undefined : ctx.active.find((candidate) => candidate.id === id);
  const next = item ? proposalFor(item, ctx.actionId, ctx.params.map((param) => param.name)) : null;
  // Choix explicite : les valeurs du run rejoué sont libérées avant d'appliquer la proposition.
  const locked: ReadonlySet<string> = user ? new Set<string>() : state.locked;
  return {
    ...state,
    locked,
    gone: user ? null : state.gone,
    picked: true,
    // Changer de sujet vide la sélection des pièces (sauf le choix automatique du sujet du run rejoué, qui la reprend ensuite).
    pieces: id !== state.subjectId ? [] : state.pieces,
    subjectId: item ? item.id : '',
    proposed: next,
    stepLabel: null,
    values: applyProposal(state.values, state.proposed?.params ?? {}, next?.params ?? {}, defaultValues(ctx.params), locked, true),
    errors: next ? Object.fromEntries(Object.entries(state.errors).filter(([name]) => !(name in next.params))) : state.errors,
  };
}

export function reduce(state: LaunchFormState, action: LaunchFormAction): LaunchFormState {
  switch (action.type) {
    case 'params': {
      const { params } = action;
      const missing = params.filter((param) => !Object.hasOwn(state.values, param.name));
      return {
        ...state,
        shownParams: [...params, ...state.shownParams.filter((old) => !params.some((param) => param.name === old.name))],
        values: missing.length === 0 ? state.values : { ...state.values, ...defaultValues(missing) },
      };
    }
    case 'edit':
      return {
        ...state,
        values: { ...state.values, [action.name]: action.value },
        errors: state.errors[action.name] ? { ...state.errors, [action.name]: '' } : state.errors,
      };
    case 'replay': {
      const values = { ...state.values };
      const locked = new Set(state.locked);
      for (const param of action.params) {
        const value = action.previous[param.name];
        if (typeof value === 'string') {
          values[param.name] = value;
          locked.add(param.name);
        }
      }
      let next: LaunchFormState = { ...state, values, locked };
      // Le sujet explicite du run rejoué est présélectionné (sans écraser ce que `?sujet=` ou un choix a posé).
      if (action.subject) {
        const id = action.subject.id;
        if (!state.picked) next = { ...next, wanted: state.wanted ?? id };
        if (action.subjectContext && Array.isArray(action.subjectPieces) && action.subjectPieces.length > 0) {
          next = { ...next, pieceOrigin: { subjectId: id, pieces: action.subjectPieces.filter((entry): entry is string => typeof entry === 'string') } };
        }
      }
      return next;
    }
    case 'select':
      return selectSubject(state, action.id, action.user, action);
    case 'resolveWanted': {
      if (state.wanted === null) return state;
      const wanted = state.wanted;
      const cleared: LaunchFormState = { ...state, wanted: null, picked: true };
      if (action.active.some((item) => item.id === wanted)) return selectSubject(cleared, wanted, false, action);
      return { ...cleared, gone: action.all.find((item) => item.id === wanted)?.title ?? wanted };
    }
    case 'subjectsChanged': {
      if (state.subjectId === '' || action.all === null) return state;
      const item = action.active.find((candidate) => candidate.id === state.subjectId);
      if (!item) {
        // Le sujet choisi n'est plus parmi les actifs (clos à la main, fichier retiré) : champ vidé, la note le dit.
        const label = action.all.find((candidate) => candidate.id === state.subjectId)?.title ?? state.subjectId;
        return { ...selectSubject(state, '', false, action), gone: label };
      }
      // Sujet modifié à la main (titre, clé Jira) : valeurs proposées recalculées, sans remplacer une valeur modifiée.
      const next = proposalFor(item, action.actionId, action.params.map((param) => param.name));
      if (sameProposal(state.proposed, next)) return state;
      return {
        ...state,
        proposed: next,
        stepLabel: next?.stepId !== state.proposed?.stepId ? null : state.stepLabel,
        values: applyProposal(state.values, state.proposed?.params ?? {}, next?.params ?? {}, defaultValues(action.params), state.locked, false),
      };
    }
    case 'stepLabel':
      return { ...state, stepLabel: action.label };
    case 'pieces':
      return { ...state, pieces: action.pieces };
    case 'piecesRefused':
      return { ...state, piecesRefresh: state.piecesRefresh + 1 };
    case 'errors':
      return { ...state, errors: action.errors };
  }
}

/**
 * Refus avant l'envoi : champ obligatoire vide, ou valeur hors du motif du paramètre (un facultatif vide n'est pas envoyé,
 * donc pas contrôlé). Le serveur refait les mêmes contrôles et fait foi. Vide : rien à reprendre.
 */
export function validate(params: readonly Param[], values: Record<string, string>): Record<string, string> {
  const refused: Record<string, string> = {};
  for (const param of params) {
    const value = values[param.name] ?? '';
    if (value.trim() === '') {
      if (param.required) refused[param.name] = 'Ce champ est obligatoire.';
    } else if (param.pattern && !matchesPattern(param.pattern, value)) {
      refused[param.name] = 'La valeur ne respecte pas le motif attendu.';
    }
  }
  return refused;
}

/** Premier paramètre refusé, dans l'ordre du manifeste : celui qui prend le focus. */
export function firstRefused(params: readonly Param[], refused: Record<string, string>): Param | undefined {
  return params.find((param) => refused[param.name]);
}

/** Valeurs envoyées : un champ facultatif vide est omis (le défaut s'applique). */
export function buildParams(params: readonly Param[], values: Record<string, string>): Record<string, string> {
  const body: Record<string, string> = {};
  for (const param of params) {
    const value = values[param.name] ?? '';
    if (!param.required && value.trim() === '') continue;
    body[param.name] = value;
  }
  return body;
}

/**
 * Options de `launchRun` : seul le sujet encore actif part avec le lancement ; les pièces ne partent que pour une action à
 * contexte de sujet avec un sujet choisi, et vides, elles sont omises.
 */
export function launchOptions(input: {
  action: Pick<ActionSummary, 'id' | 'subjectContext'>;
  params: readonly Param[];
  values: Record<string, string>;
  /** Sujet choisi, s'il est encore actif. */
  chosen: Pick<SubjectItem, 'id'> | null;
  model: ModelChoice | null;
  pieces: string[];
}): LaunchRunOptions {
  const { action, chosen } = input;
  const withPieces = action.subjectContext === true && chosen !== null;
  return {
    actionId: action.id,
    params: buildParams(input.params, input.values),
    subjectId: chosen?.id,
    model: input.model ?? undefined,
    pieces: withPieces ? piecesPayload(input.pieces) : undefined,
  };
}
