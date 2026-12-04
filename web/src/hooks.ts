import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { ApiError, fetchActions, fetchAgenda, fetchAttentes, fetchFollowup, fetchHealth, fetchRun, fetchRuns, fetchSubject, fetchSubjects, fetchTodo, markRead, markUnread, stopRun } from './api.ts';
import type { ActionsResponse, AgendaView, AttentesView, HealthResponse, RunDetail, RunFilters, RunsResponse, SubjectDetail, SubjectsResponse, TodoView } from './api.ts';
import type { FollowupResponse } from './followupModel.ts';
import { getLinkState, subscribe, subscribeLinkState, throttle } from './events.ts';
import type { BusEvent, LinkState } from './events.ts';
import { statusLabel, tokenMs } from './format.ts';
import { useInbox } from './inbox.tsx';
import { fetchQuality } from './qualityApi.ts';
import type { QualityDays, QualityReport } from './qualityApi.ts';
import { autonomyRelevant, fetchAutonomy } from './autonomyApi.ts';
import type { AutonomyState } from './autonomyApi.ts';
import { createSkeletonGate } from './skeletonGate.ts';

/** Durée d'affichage d'un CR avant qu'il soit marqué lu. */
export const MARK_DELAY_MS = 1500;
/** Plafond de rechargements d'une même requête quand le flux enchaîne les événements. */
export const RELOAD_THROTTLE_MS = 500;
/** Nouvelle tentative après une erreur réseau alors que le flux se croit connecté. */
const ERROR_RETRY_MS = 10_000;

export interface Poll<T> {
  data: T | null;
  /** Erreur de la dernière tentative ; les données précédentes restent affichées. */
  error: ApiError | Error | null;
  loading: boolean;
  /** Relit la requête tout de suite (après une écriture dont on attend l'effet). */
  reload: () => void;
}

type PollState<T> = Omit<Poll<T>, 'reload'>;

/** Une requête refusée (404, 400) ne se corrigera pas en la répétant. */
export const isPermanent = (err: unknown): boolean => err instanceof ApiError && (err.status === 404 || err.status === 400);

/** État de la connexion au flux, pour afficher une panne. */
export const useLinkState = (): LinkState => useSyncExternalStore(subscribeLinkState, getLinkState, () => 'idle');

/**
 * Lit `load` une fois, puis la relit chaque fois que le flux annonce un changement (`relevant`),
 * au plus une fois par 500 ms : jamais de fusion locale, on recharge la requête courante.
 * Hors connexion, le bus émet un `tick` toutes les 10 s : c'est l'interrogation de repli.
 * Une réponse identique à la précédente ne change pas l'état : pas de rendu inutile.
 * `enabled` à faux suspend tout.
 */
function useLiveQuery<T>(
  load: (signal: AbortSignal) => Promise<T>,
  key: string,
  relevant: (event: BusEvent) => boolean,
  enabled = true,
): Poll<T> {
  const [state, setState] = useState<PollState<T>>({ data: null, error: null, loading: enabled });
  const reloadRef = useRef<() => void>(() => undefined);
  const reload = useCallback(() => reloadRef.current(), []);
  const loadRef = useRef(load);
  loadRef.current = load;
  const relevantRef = useRef(relevant);
  relevantRef.current = relevant;

  useEffect(() => {
    if (!enabled) {
      setState({ data: null, error: null, loading: false });
      return undefined;
    }
    let lastJson = '';
    /** Vrai quand l'état affiché est une réponse réussie : seule une réponse identique alors n'a rien à rendre. */
    let settled = false;
    let current: AbortController | null = null;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let disposed = false;
    setState({ data: null, error: null, loading: true });

    const run = async (): Promise<void> => {
      clearTimeout(retry);
      current?.abort();
      const mine = new AbortController();
      current = mine;
      try {
        const data = await loadRef.current(mine.signal);
        if (mine.signal.aborted) return;
        const json = JSON.stringify(data);
        const unchanged = json === lastJson && settled;
        lastJson = json;
        settled = true;
        if (!unchanged) setState({ data, error: null, loading: false });
      } catch (err) {
        if (mine.signal.aborted) return;
        settled = false;
        setState((prev) => ({ data: prev.data, error: err instanceof Error ? err : new Error(String(err)), loading: false }));
        // Lien hors ligne ou en pause : le `tick` de repli (ou la reprise du flux) relance la lecture, pas de second minuteur.
        const link = getLinkState();
        if (!isPermanent(err) && !disposed && link !== 'offline' && link !== 'paused') retry = setTimeout(() => void run(), ERROR_RETRY_MS);
      }
    };

    const throttled = throttle(() => void run(), RELOAD_THROTTLE_MS);
    void run();
    reloadRef.current = () => void run();
    const unsubscribe = subscribe((event) => {
      if (relevantRef.current(event)) throttled.call();
    });

    return () => {
      disposed = true;
      reloadRef.current = () => undefined;
      unsubscribe();
      throttled.cancel();
      clearTimeout(retry);
      current?.abort();
    };
  }, [key, enabled]);

  return useMemo(() => ({ ...state, reload }), [state, reload]);
}

const listChanged = (event: BusEvent): boolean =>
  event.type === 'hello' ||
  event.type === 'tick' ||
  event.type === 'run' ||
  event.type === 'removed' ||
  event.type === 'end' ||
  event.type === 'rescan';

export const useRuns = (filters: RunFilters, enabled = true): Poll<RunsResponse> =>
  useLiveQuery<RunsResponse>((signal) => fetchRuns(filters, signal), `runs:${JSON.stringify(filters)}`, listChanged, enabled);

/** Fin ou disparition d'un run, (re)connexion, rescan : jamais un `run` ni un `tick` (un par ligne de transcript d'un run actif). */
const settledChanged = (event: BusEvent): boolean =>
  event.type === 'hello' || event.type === 'end' || event.type === 'removed' || event.type === 'rescan';

/**
 * Liste des runs relue seulement quand un run finit ou disparaît : pour une pastille qui n'a besoin que du statut
 * final (panneau Déclenchements), pas de la progression en direct. `enabled` à faux : aucune lecture.
 */
export const useRunsOnSettle = (filters: RunFilters, enabled = true): Poll<RunsResponse> =>
  useLiveQuery<RunsResponse>((signal) => fetchRuns(filters, signal), `runs-settled:${JSON.stringify(filters)}`, settledChanged, enabled);

/**
 * Actions du registre avec l'état lu par leurs lecteurs : relues avec la liste des runs (`run`, `rescan`, `hello`).
 * `enabled` à faux : aucune lecture ni abonnement au flux (la palette fermée).
 */
export const useActions = (enabled = true): Poll<ActionsResponse> =>
  useLiveQuery<ActionsResponse>((signal) => fetchActions(signal), 'actions', listChanged, enabled);

/**
 * Sujets (ADR-0029) : relus avec la liste des runs (leur nombre et leur dernier run changent avec eux). Un `sujet.yaml`
 * modifié à la main se voit à la relecture suivante (événement, ou repli toutes les 10 s hors connexion).
 * `enabled` à faux : aucune lecture (palette fermée). Le formulaire de lancement le lit toujours, pour son champ « Sujet ».
 */
export const useSubjects = (enabled = true): Poll<SubjectsResponse> =>
  useLiveQuery<SubjectsResponse>((signal) => fetchSubjects(signal), 'subjects', listChanged, enabled);

/** Page d'un sujet : relue avec les runs, comme la liste. */
export const useSubject = (id: string): Poll<SubjectDetail> =>
  useLiveQuery<SubjectDetail>((signal) => fetchSubject(id, signal), `subject:${id}`, listChanged);

/** Suivis post-livraison d'un sujet (#159) : relus avec la liste des runs, un relevé ou un bilan arrive par un run. */
export const useFollowup = (id: string): Poll<FollowupResponse> =>
  useLiveQuery<FollowupResponse>((signal) => fetchFollowup(id, signal), `followup:${id}`, listChanged);

/** Détail d'un run : rechargé sur un `run` ou un `end` de son id, et après chaque (re)connexion. */
export const useRun = (id: string): Poll<RunDetail> =>
  useLiveQuery<RunDetail>(
    (signal) => fetchRun(id, signal),
    `run:${id}`,
    (event) =>
      event.type === 'hello' ||
      event.type === 'tick' ||
      ((event.type === 'run' || event.type === 'end' || event.type === 'removed') && event.id === id),
  );

/** Vrai tant que l'onglet est visible. */
function useTabVisible(): boolean {
  const [visible, setVisible] = useState(() => document.visibilityState === 'visible');
  useEffect(() => {
    const onChange = (): void => setVisible(document.visibilityState === 'visible');
    document.addEventListener('visibilitychange', onChange);
    return () => document.removeEventListener('visibilitychange', onChange);
  }, []);
  return visible;
}

export interface ReadControl {
  /** Heure de lecture, null si non lu. */
  readAt: string | null;
  /** Le CR peut être marqué : run final. */
  markable: boolean;
  busy: boolean;
  error: string | null;
  read: () => void;
  unread: () => void;
}

/**
 * Marquage de lecture d'un run. La minuterie de 1,5 s court seulement quand le run est chargé
 * et final, sans erreur de lecture, pas encore lu, et l'onglet visible ; elle est annulée au
 * démontage et au changement d'id (le composant est remonté par id), repart de zéro au retour
 * d'un onglet masqué, ne marque qu'une fois par visite, et reste coupée après « Marquer non lu ».
 * Un échec du POST s'affiche sans nouvelle tentative.
 */
export function useReadControl(id: string, run: RunDetail | null, fetchFailed: boolean): ReadControl {
  const { refresh } = useInbox();
  const visible = useTabVisible();
  const [override, setOverride] = useState<string | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  /** `done` : un marquage a déjà été tenté pendant cette visite. `disabled` : Arnaud a choisi « non lu ». */
  const visit = useRef({ done: false, disabled: false });

  const markable = run !== null && run.status !== 'EN_COURS';
  const readAt = override !== undefined ? override : (run?.readAt ?? null);
  const eligible = markable && !fetchFailed && readAt === null && visible;

  const apply = useCallback(
    async (kind: 'read' | 'unread'): Promise<void> => {
      setBusy(true);
      setError(null);
      try {
        const result = kind === 'read' ? await markRead(id) : await markUnread(id);
        setOverride(result.readAt);
        refresh();
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      } finally {
        setBusy(false);
      }
    },
    [id, refresh],
  );

  useEffect(() => {
    if (!eligible || visit.current.done || visit.current.disabled) return undefined;
    const timer = setTimeout(() => {
      visit.current.done = true;
      void apply('read');
    }, MARK_DELAY_MS);
    return () => clearTimeout(timer);
  }, [eligible, apply]);

  return {
    readAt,
    markable,
    busy,
    error,
    read: () => {
      visit.current.done = true;
      void apply('read');
    },
    unread: () => {
      visit.current.disabled = true;
      void apply('unread');
    },
  };
}

/** Au-delà, un arrêt demandé sans statut final se lit « le worker ne répond pas ». */
export const STOP_LATE_MS = 30_000;
/** Repli de la confirmation de l'arrêt, si le jeton `--stop-confirm` est illisible. */
const STOP_CONFIRM_FALLBACK_MS = 4000;
/** Un appui plus proche que ça de l'entrée en confirmation est un double-clic ou une touche maintenue, pas une confirmation. */
const STOP_CONFIRM_GUARD_MS = 400;

export type StopPhase = 'idle' | 'confirm' | 'sending' | 'requested' | 'late';

export interface StopControl {
  phase: StopPhase;
  /** Échec de l'envoi (réseau, 403, 404, 503) ; le bouton redevient actif. */
  error: string | null;
  /** 409 : le run était déjà terminé, voici son statut réel (le détail est rechargé). */
  notice: string | null;
  /** Vrai une fois que le statut final est arrivé après un arrêt demandé : la vue y ramène le focus. */
  settled: boolean;
  /** Premier geste : demande de confirmation ; second geste dans le délai : envoi. */
  press: () => void;
  /** Annule la confirmation en cours (Échap). */
  cancel: () => void;
}

/**
 * Arrêt d'un run non final, en deux gestes sans modale : « Arrêter » devient « Confirmer l'arrêt » pendant 4 s,
 * puis revient. Après le 202, l'état « arrêt demandé » dure jusqu'au statut final (le panneau disparaît alors) ;
 * le compteur de 30 s part de la réponse 202, ou de `stopRequestedAt` relu au chargement, jamais du clic.
 * Un 409 recharge le détail et garde un message avec le statut réel.
 */
export function useStopControl(run: RunDetail | null, reload: () => void): StopControl {
  const [step, setStep] = useState<'idle' | 'confirm' | 'sending'>('idle');
  /** Point de départ des 30 s : la réponse 202 (`requested`). */
  const [ackAt, setAckAt] = useState<number | null>(null);
  /** Réponse `already` : le départ est le `stopRequestedAt` du serveur ; en attendant qu'il arrive, l'instant de la réponse. */
  const [alreadyAt, setAlreadyAt] = useState<number | null>(null);
  const [settled, setSettled] = useState(false);
  const [lateFor, setLateFor] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const firstSeen = useRef<number | null>(null);
  /** Instant d'entrée en confirmation (performance.now) ; 0 hors confirmation. */
  const confirmSince = useRef(0);
  /** Un arrêt a été demandé et le statut final n'est pas encore là. */
  const awaiting = useRef(false);

  const active = run !== null && run.status === 'EN_COURS';
  const serverIso = active ? run.stopRequestedAt : null;
  let serverStart: number | null = null;
  if (serverIso) {
    const parsed = Date.parse(serverIso);
    if (Number.isNaN(parsed)) {
      firstSeen.current ??= Date.now();
      serverStart = firstSeen.current;
    } else {
      serverStart = parsed;
    }
  }
  const start = active ? (ackAt ?? serverStart ?? alreadyAt) : null;
  const finalStatus = run !== null && run.status !== 'EN_COURS' ? run.status : null;

  useEffect(() => {
    if (start !== null) awaiting.current = true;
  }, [start]);

  // Statut final : l'erreur d'envoi n'a plus d'objet (le notice du 409 reste) ; après un arrêt demandé, on le dit.
  useEffect(() => {
    if (finalStatus === null) return;
    setError(null);
    if (!awaiting.current) return;
    awaiting.current = false;
    setNotice(`Le run est terminé : ${statusLabel(finalStatus)}.`);
    setSettled(true);
  }, [finalStatus]);

  // Compteur de 30 s : un seul minuteur par point de départ.
  useEffect(() => {
    if (start === null) return undefined;
    const remaining = STOP_LATE_MS - (Date.now() - start);
    if (remaining <= 0) {
      setLateFor(start);
      return undefined;
    }
    const timer = setTimeout(() => setLateFor(start), remaining);
    return () => clearTimeout(timer);
  }, [start]);

  // Confirmation : revient à « Arrêter » au bout de 4 s.
  useEffect(() => {
    if (step !== 'confirm') return undefined;
    const timer = setTimeout(() => setStep('idle'), tokenMs('--stop-confirm', STOP_CONFIRM_FALLBACK_MS));
    return () => clearTimeout(timer);
  }, [step]);

  const send = useCallback(async (id: string): Promise<void> => {
    setStep('sending');
    setError(null);
    setNotice(null);
    try {
      const ack = await stopRun(id);
      if (ack.status === 'already') setAlreadyAt(Date.now());
      else setAckAt(Date.now());
      reload();
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        setNotice(
          err.runStatus
            ? `Le run était déjà terminé : ${statusLabel(err.runStatus)}.`
            : 'Le run était déjà terminé.',
        );
        reload();
      } else {
        setError(err instanceof Error ? err.message : String(err));
      }
    } finally {
      setStep('idle');
    }
  }, [reload]);

  let phase: StopPhase = 'idle';
  if (step === 'sending') phase = 'sending';
  else if (start !== null) phase = lateFor === start ? 'late' : 'requested';
  else if (step === 'confirm') phase = 'confirm';

  return {
    phase,
    error,
    notice,
    settled,
    press: () => {
      if (!active || !run || phase === 'sending' || phase === 'requested' || phase === 'late') return;
      if (phase === 'confirm') {
        if (performance.now() - confirmSince.current < STOP_CONFIRM_GUARD_MS) return;
        void send(run.id);
      } else {
        confirmSince.current = performance.now();
        setError(null);
        setNotice(null);
        setStep('confirm');
      }
    },
    cancel: () => setStep((current) => (current === 'confirm' ? 'idle' : current)),
  };
}

/**
 * To-do Notion (#37) : relue avec la liste des runs (fin d'un run de l'action qui la fournit, `rescan`, `hello`) ;
 * aucun événement nouveau. `enabled` à faux : aucune lecture (palette fermée).
 */
export const useTodo = (enabled = true): Poll<TodoView> =>
  useLiveQuery<TodoView>((signal) => fetchTodo(signal), 'todo', listChanged, enabled);

/** Agenda (#48, ADR-0055) : relu avec la liste des runs, comme la to-do ; aucun sondage périodique (D339). */
export const useAgenda = (enabled = true): Poll<AgendaView> =>
  useLiveQuery<AgendaView>((signal) => fetchAgenda(signal), 'agenda', listChanged, enabled);

/** Attentes (#48, ADR-0055) : relues avec la liste des runs. */
export const useAttentes = (enabled = true): Poll<AttentesView> =>
  useLiveQuery<AttentesView>((signal) => fetchAttentes(signal), 'attentes', listChanged, enabled);

/**
 * Santé du poste pour « Ce qui bloque » (#48, D335) : relue avec la liste des runs et au repli de 10 s hors connexion.
 * Le bandeau des problèmes (ServerIssues) garde son propre sondage ; celle-ci ne déclare jamais le serveur tombé.
 */
export const useHealth = (enabled = true): Poll<HealthResponse> =>
  useLiveQuery<HealthResponse>((signal) => fetchHealth(signal), 'health', listChanged, enabled);

/**
 * Visibilité du squelette de chargement (#78, D139) : faux pendant les 150 premières ms d'attente, vrai ensuite, et
 * gardé 300 ms au moins une fois visible. `waiting` vient de `isWaiting` (premier chargement sans donnée ni erreur).
 */
export function useDelayedSkeleton(waiting: boolean): boolean {
  const [visible, setVisible] = useState(false);
  const gate = useRef<ReturnType<typeof createSkeletonGate> | null>(null);
  useEffect(() => {
    const created = createSkeletonGate(setVisible, {
      now: () => performance.now(),
      setTimeout: (fn, ms) => setTimeout(fn, ms),
      clearTimeout: (id) => clearTimeout(id as ReturnType<typeof setTimeout>),
    });
    gate.current = created;
    return () => {
      created.dispose();
      gate.current = null;
    };
  }, []);
  useEffect(() => {
    gate.current?.update(waiting);
  }, [waiting]);
  return visible;
}

/** Rapport de qualité (#42) relu avec la liste des runs : une décision se pose sur un run, la marque suit son événement. */
export const useQualityReport = (days: QualityDays, enabled = true): Poll<QualityReport> =>
  useLiveQuery<QualityReport>((signal) => fetchQuality(days, signal), `quality:${days}`, listChanged, enabled);

/** Échelle d'autonomie (#44) relue avec la liste des runs : un geste automatique naît comme une suite. */
export const useAutonomy = (enabled = true): Poll<AutonomyState> =>
  useLiveQuery<AutonomyState>((signal) => fetchAutonomy(signal), 'autonomy', autonomyRelevant, enabled);
