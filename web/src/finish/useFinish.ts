// Fin de run marquée dans le dashboard (M4, lot H2) : toasts, son, titre et favicon de l'onglet.
//
// Tout part du signal `run_fini` (`signals.ts`) ; personne ne relit le bus brut. Deux couches :
//   1. fonctions pures (file des toasts, durées, plafond de trois, règle « détail ouvert », synthèse au retour d'un
//      onglet caché, titre) : `reduceFinish`, `flushMissed`, `pushToast`… sans DOM ni horloge, couvertes par
//      `test/finish.test.ts` ;
//   2. le hook `useFinish()`, branchement mince : abonnement aux signaux, route ouverte, visibilité de l'onglet,
//      appel du son (`notifyRunFinished`), titre, favicon.
//
// Règles (section 2 du plan M4) :
//   - un toast par run fini, trois au plus ; au-delà, les plus anciens se replient dans un toast « + n autres » ;
//   - aucun toast pour le run dont le détail est ouvert à l'écran (Arnaud regarde déjà), mais le son joue ;
//   - onglet caché : pas de toast, une lampe laiton sur la favicon, le son joue (flux gardé ouvert, D9) ; au retour,
//     un seul toast de synthèse « Terminés entre-temps : 2 OK, 1 en panne », sans son ;
//   - un son par fin : le regroupement de plusieurs fins proches est fait par `sound.ts` ;
//   - focus dans le formulaire de lancement : les toasts sont retenus (le son joue) et passent au blur du formulaire
//     ou à son envoi (revue de design de M4 : un toast recouvrait un champ à 960 px).
//
// Exports : TOAST_DURATIONS_MS, MAX_TOASTS, toastDuration, ctaFor, runToast, summaryToast, moreToast, shouldToast,
//           pushToast, dismissToast, dropRunToasts, FORM_SELECTOR, reduceFinish, flushMissed, releaseHeld, titleFor,
//           FAVICON_LAMP_HREF, useFinish.
import { useCallback, useEffect, useRef, useState } from 'react';
import type { InboxResponse, RunStatus, RunSummary } from '../api.ts';
import { formatCost, formatDuration, plural } from '../format.ts';
import { dashboardPath, parseRoute, runPath, useLocationKey } from '../routes.ts';
import { summarizeStatuses, subscribeSignals } from '../signals.ts';
import type { Signal } from '../signals.ts';
import { loudestStatus, notifyRunFinished } from './sound.ts';

// ---------------------------------------------------------------------------------------------------------------
// Toasts : données

export type ToastKind = 'run' | 'summary' | 'more';

export interface Toast {
  /** Identité stable : l'id du run pour un toast de run, `summary` et `more` pour les deux autres. */
  id: string;
  kind: ToastKind;
  /** Statut final du run, ou le plus grave de la synthèse ; null pour « + n autres ». */
  status: RunStatus | null;
  title: string;
  /** Ligne de méta : le résumé du CR (ADR-0048), sinon durée et coût, ou cause d'un échec. Vide : pas de ligne. */
  meta: string;
  /** La méta est le résumé du CR : deux lignes au plus (`data-resume`). Absent sinon. */
  metaIsResume?: true;
  /** Libellé du lien d'action (« Ouvrir le CR », « Décider »…). */
  cta: string;
  /** Destination du clic : le run, ou la boîte. */
  href: string;
  /** Durée d'affichage hors survol, en millisecondes. */
  durationMs: number;
  /** Incrémenté quand le toast est mis à jour sur place : remet le compte à rebours à zéro. */
  stamp: number;
  /** « + n autres » : nombre de toasts repliés. */
  count: number;
}

/** Durée d'affichage selon le statut (tableau de la section 2 du plan M4). */
export const TOAST_DURATIONS_MS: Readonly<Record<RunStatus, number>> = {
  OK: 6_000,
  PARTIEL: 8_000,
  A_VALIDER: 12_000,
  A_REPONDRE: 12_000,
  INCONNU: 8_000,
  PANNE: 12_000,
  ECHEC: 12_000,
  TIMEOUT: 12_000,
  ARRETE: 4_000,
  EN_COURS: 6_000,
};
export const SUMMARY_DURATION_MS = 8_000;
export const MORE_DURATION_MS = 8_000;
/** Toasts visibles en même temps (hors « + n autres »). */
export const MAX_TOASTS = 3;

export const toastDuration = (status: RunStatus): number => TOAST_DURATIONS_MS[status] ?? 6_000;

/** « Décider » pour un CR qui attend une décision, « Répondre » pour un CR qui pose des questions, « Ouvrir le CR » sinon. */
export const ctaFor = (status: RunStatus): string =>
  status === 'A_VALIDER' ? 'Décider' : status === 'A_REPONDRE' ? 'Répondre' : 'Ouvrir le CR';

const FAILURES: readonly RunStatus[] = ['PANNE', 'ECHEC', 'TIMEOUT'];
const MAX_CAUSE = 120;

/** Une ligne de méta : la cause pour un échec (à défaut, la durée), durée et coût sinon. */
export function metaFor(run: Pick<RunSummary, 'status' | 'cause' | 'durationMs' | 'costUsd'>): string {
  const cause = run.cause?.replace(/\s+/g, ' ').trim() ?? '';
  if (FAILURES.includes(run.status) && cause !== '') return cause.length > MAX_CAUSE ? `${cause.slice(0, MAX_CAUSE - 1)}…` : cause;
  const parts: string[] = [];
  if (run.durationMs !== null) parts.push(formatDuration(run.durationMs));
  const cost = formatCost(run.costUsd);
  if (cost !== null) parts.push(cost);
  return parts.join(' · ');
}

export function runToast(run: RunSummary, stamp = 0): Toast {
  return {
    id: run.id,
    kind: 'run',
    status: run.status,
    title: run.label || run.actionId,
    meta: run.resume ? run.resume : metaFor(run),
    ...(run.resume ? { metaIsResume: true as const } : {}),
    cta: ctaFor(run.status),
    href: runPath(run.id),
    durationMs: toastDuration(run.status),
    stamp,
    count: 0,
  };
}

/** « Terminés entre-temps : 2 OK, 1 en panne » ; null si rien ne s'est terminé. */
export function summaryToast(statuses: readonly RunStatus[], stamp = 0): Toast | null {
  if (statuses.length === 0) return null;
  const lead = statuses.length > 1 ? 'Terminés entre-temps' : 'Terminé entre-temps';
  return {
    id: 'summary',
    kind: 'summary',
    status: loudestStatus(statuses) ?? statuses[0] ?? null,
    title: `${lead} : ${summarizeStatuses(statuses)}`,
    meta: '',
    cta: 'Ouvrir la boîte',
    href: dashboardPath(),
    durationMs: SUMMARY_DURATION_MS,
    stamp,
    count: 0,
  };
}

export function moreToast(count: number, stamp = 0): Toast {
  return {
    id: 'more',
    kind: 'more',
    status: null,
    title: `+ ${plural(count, 'autre', 'autres')}`,
    meta: 'runs terminés',
    cta: 'Ouvrir la boîte',
    href: dashboardPath(),
    durationMs: MORE_DURATION_MS,
    stamp,
    count,
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Toasts : file

/**
 * Ajoute un toast en bas de la pile (le plus récent en bas). Un toast de même id est remplacé. Au-delà de
 * `MAX_TOASTS`, le plus ancien se replie dans « + n autres », placé tout en haut de la pile.
 */
export function pushToast(toasts: readonly Toast[], toast: Toast): Toast[] {
  const more = toasts.find((t) => t.kind === 'more');
  const shown = toasts.filter((t) => t.kind !== 'more' && t.id !== toast.id);
  shown.push(toast);
  let folded = more?.count ?? 0;
  const before = folded;
  while (shown.length > MAX_TOASTS) {
    shown.shift();
    folded += 1;
  }
  if (folded === 0) return shown;
  return [moreToast(folded, folded === before ? (more?.stamp ?? 0) : (more?.stamp ?? 0) + 1), ...shown];
}

export const dismissToast = (toasts: readonly Toast[], id: string): Toast[] => toasts.filter((t) => t.id !== id);

/** Le détail d'un run vient de s'ouvrir : son toast n'a plus de raison d'être (affiché ou retenu). */
export const dropRunToasts = (toasts: readonly Toast[], runId: string): Toast[] =>
  toasts.filter((t) => !(t.kind === 'run' && t.id === runId));

/** Sélecteur du formulaire de lancement, dont la saisie retient les toasts. */
export const FORM_SELECTOR = '.page--form';

// ---------------------------------------------------------------------------------------------------------------
// Décision à la réception d'un signal

export interface FinishState {
  toasts: readonly Toast[];
  /** Runs finis pendant que personne ne regardait (onglet caché ou flux coupé), pour la synthèse du retour. */
  missed: ReadonlyMap<string, RunStatus>;
  /** Toasts retenus pendant la saisie d'un formulaire de lancement ; absent : aucun. */
  held?: readonly Toast[];
}

export interface FinishContext {
  /** Run dont le détail est affiché, null ailleurs. */
  openRunId: string | null;
  /** Onglet caché. */
  hidden: boolean;
  /**
   * Focus dans le formulaire de lancement (`.page--form`) : les toasts attendent, sans rien perdre, que le focus en
   * sorte ou que le formulaire parte. Un toast posé en bas à droite recouvrirait sinon un champ à 960 px.
   */
  formFocused?: boolean;
}

export interface FinishEffects {
  /** Son à jouer (la réunion de plusieurs fins est faite par `sound.ts`). */
  sound: { status: RunStatus; runId: string } | null;
  /** Une fin a eu lieu pendant que l'onglet était caché : lampe sur la favicon. */
  lamp: boolean;
}

export const createFinishState = (): FinishState => ({ toasts: [], missed: new Map() });

const NO_EFFECTS: FinishEffects = { sound: null, lamp: false };
const MAX_MISSED = 200;

/** Vrai si la fin de ce run mérite un toast : onglet visible et détail du run pas ouvert. */
export const shouldToast = (runId: string, ctx: FinishContext): boolean => !ctx.hidden && ctx.openRunId !== runId;

function remember(missed: ReadonlyMap<string, RunStatus>, runs: readonly { id: string; status: RunStatus }[]): Map<string, RunStatus> {
  const next = new Map(missed);
  for (const run of runs) {
    next.delete(run.id);
    next.set(run.id, run.status);
  }
  while (next.size > MAX_MISSED) {
    const oldest = next.keys().next();
    if (oldest.done) break;
    next.delete(oldest.value);
  }
  return next;
}

/** Retient un toast pendant la saisie (un toast de même id remplace l'ancien), ou le pose tout de suite. */
function deliver(state: FinishState, toast: Toast, ctx: FinishContext): FinishState {
  if (!ctx.formFocused) return { ...state, toasts: pushToast(state.toasts, toast) };
  return { ...state, held: [...(state.held ?? []).filter((t) => t.id !== toast.id), toast] };
}

/** Le focus a quitté le formulaire, ou il a été envoyé : les toasts retenus passent, dans leur ordre d'arrivée. */
export function releaseHeld(state: FinishState): FinishState {
  const held = state.held ?? [];
  if (held.length === 0) return state;
  let toasts = state.toasts;
  for (const toast of held) toasts = pushToast(toasts, toast);
  return { ...state, toasts, held: [] };
}

const stampOf = (state: FinishState, id: string): number =>
  Math.max(state.toasts.find((t) => t.id === id)?.stamp ?? 0, state.held?.find((t) => t.id === id)?.stamp ?? 0);

/** Synthèse des fins manquées, sauf le run dont le détail est ouvert ; vide la mémoire. */
export function flushMissed(state: FinishState, ctx: FinishContext): FinishState {
  if (state.missed.size === 0) return state;
  const statuses: RunStatus[] = [];
  for (const [id, status] of state.missed) if (id !== ctx.openRunId) statuses.push(status);
  const base = { ...state, missed: new Map<string, RunStatus>() };
  const toast = summaryToast(statuses, stampOf(state, 'summary') + 1);
  return toast === null ? base : deliver(base, toast, ctx);
}

export function reduceFinish(state: FinishState, signal: Signal, ctx: FinishContext): { state: FinishState; effects: FinishEffects } {
  if (signal.name === 'run_fini' && signal.run !== null) {
    const run = signal.run;
    const effects: FinishEffects = { sound: { status: run.status, runId: run.id }, lamp: ctx.hidden };
    if (ctx.hidden) return { state: { ...state, missed: remember(state.missed, [run]) }, effects };
    if (!shouldToast(run.id, ctx)) return { state, effects };
    return { state: deliver(state, runToast(run, stampOf(state, run.id) + 1), ctx), effects };
  }
  if (signal.name === 'rattrapage' && signal.runs !== null) {
    // Jamais de son au retour : les fins ont déjà sonné, ou personne n'était là pour les entendre.
    const missed = remember(state.missed, signal.runs);
    const next = { ...state, missed };
    return { state: ctx.hidden ? next : flushMissed(next, ctx), effects: { sound: null, lamp: ctx.hidden && signal.runs.length > 0 } };
  }
  return { state, effects: NO_EFFECTS };
}

// ---------------------------------------------------------------------------------------------------------------
// Titre et favicon

/** « (14) iZy OS » : le nombre de CR à relire, valable sur tous les écrans (la Boîte CR est devenue l'accueil). */
export const titleFor = (total: number | null | undefined): string =>
  total !== null && total !== undefined && total > 0 ? `(${total}) iZy OS` : 'iZy OS';

/**
 * Logo de la barre haute (comme `index.html`) avec une lampe allumée sur l'angle haut droit : sarcelle vive
 * (accent sombre #53e0db), cerclée d'encre (#0f1726) pour se détacher de la plaque. Le non-lu est sarcelle (DESIGN.md).
 */
export const FAVICON_LAMP_HREF =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Cpath d='M9 2h20l1 1v20l-7 7H3l-1-1V9z' fill='%23006b6c'/%3E%3Cpath d='M10 22l6-13 6 13M12.6 17h6.8' fill='none' stroke='%23f8fdfd' stroke-width='2.8' stroke-linecap='round' stroke-linejoin='round'/%3E%3Ccircle cx='24.5' cy='7.5' r='7.5' fill='%2353e0db' stroke='%230f1726' stroke-width='2.5'/%3E%3C/svg%3E";

// ---------------------------------------------------------------------------------------------------------------
// Hook

export interface FinishApi {
  toasts: readonly Toast[];
  dismiss: (id: string) => void;
}

const inLaunchForm = (element: Element | null): boolean => element?.closest?.(FORM_SELECTOR) != null;

function iconLink(): HTMLLinkElement | null {
  return document.querySelector<HTMLLinkElement>('link[rel="icon"]');
}

/**
 * À monter une fois, sous `InboxProvider` (le titre lit la boîte). Rend la pile de toasts à afficher.
 * `total` : nombre d'éléments de la boîte, pour le titre de l'onglet.
 */
export function useFinish(inbox: InboxResponse | null): FinishApi {
  const [state, setState] = useState<FinishState>(createFinishState);
  // La référence est la source de vérité (les signaux arrivent hors rendu) ; `setState` ne sert qu'à redessiner.
  const stateRef = useRef(state);
  const commit = useCallback((next: FinishState): void => {
    if (next === stateRef.current) return;
    stateRef.current = next;
    setState(next);
  }, []);

  const context = useCallback((): FinishContext => {
    const route = parseRoute(location.pathname);
    return {
      openRunId: route.name === 'run' ? route.id : null,
      hidden: document.visibilityState === 'hidden',
      formFocused: inLaunchForm(document.activeElement),
    };
  }, []);

  // Titre de l'onglet : suit toujours la boîte.
  const total = inbox?.total ?? null;
  useEffect(() => {
    document.title = titleFor(total);
  }, [total]);

  // Lampe de la favicon : allumée par une fin pendant l'absence, éteinte au retour.
  const lampOriginal = useRef<string | null>(null);
  const setLamp = useCallback((on: boolean): void => {
    const link = iconLink();
    if (link === null) return;
    if (on) {
      if (lampOriginal.current === null) lampOriginal.current = link.href;
      link.href = FAVICON_LAMP_HREF;
    } else if (lampOriginal.current !== null) {
      link.href = lampOriginal.current;
      lampOriginal.current = null;
    }
  }, []);

  useEffect(() => {
    const unsubscribe = subscribeSignals((signal) => {
      const { state: next, effects } = reduceFinish(stateRef.current, signal, context());
      commit(next);
      if (effects.sound !== null) notifyRunFinished(effects.sound.status, effects.sound.runId);
      if (effects.lamp) setLamp(true);
    });
    const onVisibility = (): void => {
      if (document.visibilityState !== 'visible') return;
      setLamp(false);
      commit(flushMissed(stateRef.current, context()));
    };
    // Saisie d'un formulaire de lancement : les toasts retenus passent quand le focus en sort, ou à l'envoi.
    const onFocusOut = (event: FocusEvent): void => {
      if (!inLaunchForm(event.target as Element | null) || inLaunchForm(event.relatedTarget as Element | null)) return;
      commit(releaseHeld(stateRef.current));
    };
    const onSubmit = (event: SubmitEvent): void => {
      if (inLaunchForm(event.target as Element | null)) commit(releaseHeld(stateRef.current));
    };
    document.addEventListener('visibilitychange', onVisibility);
    document.addEventListener('focusout', onFocusOut);
    document.addEventListener('submit', onSubmit);
    return () => {
      unsubscribe();
      document.removeEventListener('visibilitychange', onVisibility);
      document.removeEventListener('focusout', onFocusOut);
      document.removeEventListener('submit', onSubmit);
      setLamp(false);
    };
  }, [commit, context, setLamp]);

  // Changement d'écran : un formulaire quitté sans blur (élément démonté) libère ses toasts ; le détail d'un run qui
  // s'ouvre (par le toast ou autrement) fait disparaître le toast de ce run, affiché ou retenu.
  const location_ = useLocationKey();
  useEffect(() => {
    let next = stateRef.current;
    if (!inLaunchForm(document.activeElement)) next = releaseHeld(next);
    const route = parseRoute(location_.split('?')[0] ?? '/');
    if (route.name === 'run') {
      const toasts = dropRunToasts(next.toasts, route.id);
      if (toasts.length !== next.toasts.length) next = { ...next, toasts };
    }
    commit(next);
  }, [commit, location_]);

  const dismiss = useCallback(
    (id: string): void => commit({ ...stateRef.current, toasts: dismissToast(stateRef.current.toasts, id) }),
    [commit],
  );

  return { toasts: state.toasts, dismiss };
}
