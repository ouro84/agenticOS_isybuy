// État d'iZy (M4, lot G) : logique pure, sans DOM ni horloge ni réseau ; testée par `test/izy-state.test.ts`.
//
// Deux parties :
//   1. La mine et l'anneau (`deriveIzy`) : table « États visuels et déclencheurs » de la section 1 du plan M4.
//      Première condition vraie, dans l'ordre : hors_ligne, panne, a_valider, concentre, content, neutre.
//      Panne récente et décision à prendre passent d'abord : elles attendent un geste d'Arnaud. Ensuite, si un run
//      tourne, iZy est au travail, même boîte vide (décision d'Arnaud du 23 novembre 2026) ; content vient après.
//      Règle D11 : seule une panne non lue, finie depuis moins de `panne_heures`, met iZy en mine « panne » ;
//      les vieux échecs hérités restent dans la boîte sans figer sa mine. `nextDeadline` dit quand le temps seul
//      changera la mine (fin des 5 s de coupure, panne qui vieillit), pour poser un seul minuteur.
//   2. La file de la bulle (`offerLine`, `dismissLine`, `releaseLine`…) : une réplique affichée, une en attente au
//      plus ; priorités, cadence des répliques d'ambiance, fusion des fins de run proches en `lot_termine`,
//      niveau « toutes / importantes / aucune ». Le composant `Izy.tsx` n'y ajoute que les minuteurs.
import type { InboxItem, RunStatus, RunSummary } from '../api.ts';
import type { LinkState } from '../events.ts';
import type { BubbleLevel } from '../prefs.ts';

// Mêmes formes que dans IzyFace.tsx, recopiées : ce module est importé par les tests du `tsc` racine, sans JSX.
export type IzyExpression = 'neutre' | 'concentre' | 'a_valider' | 'content' | 'panne' | 'hors_ligne';
export interface IzyActivity {
  active: number;
  queued: number;
}

// ---------------------------------------------------------------------------------------------------------------
// Mine et anneau

/** Lien coupé depuis 5 s : mine « hors ligne » (comme `lien_coupe` dans signals.ts). */
export const OFFLINE_AFTER_MS = 5_000;
const HOUR_MS = 3_600_000;

export interface IzyInput {
  now: number;
  link: LinkState;
  /** Début de la coupure en cours (ms), null si le lien n'est pas `offline`. */
  offlineSince: number | null;
  /** Dernière réponse de la boîte ; null tant qu'elle n'est pas chargée (ni panne, ni à valider, ni content). */
  inbox: { total: number; items: readonly InboxItem[] } | null;
  /** Runs EN_COURS, file comprise (même requête que la bande En cours). */
  running: readonly RunSummary[];
  /** `reglages.panne_heures` de persona.yaml. */
  panneHeures: number;
}

export interface IzyView {
  expression: IzyExpression;
  /** Pastille : losange A_VALIDER, triangle PANNE, croix ECHEC (TIMEOUT compris), cercle INCONNU. */
  mark: RunStatus | undefined;
  activity: IzyActivity;
}

const ended = (item: InboxItem): number => (item.endedAt ? Date.parse(item.endedAt) : Number.NaN);

/** Panne non lue la plus récente, finie depuis moins de `panneHeures` ; null sinon. */
export function recentFailure(items: readonly InboxItem[], now: number, panneHeures: number): InboxItem | null {
  const limit = panneHeures * HOUR_MS;
  let best: InboxItem | null = null;
  for (const item of items) {
    if (item.group !== 'echecs' || item.readAt !== null || item.legacy) continue;
    const at = ended(item);
    if (Number.isNaN(at) || now - at >= limit) continue;
    if (!best || at > ended(best)) best = item;
  }
  return best;
}

export function activityOf(running: readonly RunSummary[]): IzyActivity {
  let active = 0;
  let queued = 0;
  for (const run of running) {
    if (run.status !== 'EN_COURS') continue;
    if (run.queued) queued += 1;
    else active += 1;
  }
  return { active, queued };
}

export function deriveIzy(input: IzyInput): IzyView {
  const activity = activityOf(input.running);
  const view = (expression: IzyExpression, mark?: RunStatus): IzyView => ({ expression, mark, activity });

  if (input.link === 'offline' && input.offlineSince !== null && input.now - input.offlineSince >= OFFLINE_AFTER_MS) {
    return view('hors_ligne');
  }
  if (input.inbox) {
    const failure = recentFailure(input.inbox.items, input.now, input.panneHeures);
    // TIMEOUT prend la croix d'ECHEC (plan M4) ; INCONNU, que la boîte range aussi dans les échecs, garde son cercle.
    if (failure) return view('panne', failure.status === 'TIMEOUT' ? 'ECHEC' : failure.status);
    // Questions avant propositions (ordre de la boîte) : la marque reprend la bulle d'A_REPONDRE, sinon le losange.
    if (input.inbox.items.some((item) => item.group === 'a-repondre')) return view('a_valider', 'A_REPONDRE');
    if (input.inbox.items.some((item) => item.group === 'a-valider')) return view('a_valider', 'A_VALIDER');
  }
  if (activity.active > 0) return view('concentre');
  if (input.inbox && input.inbox.total === 0) return view('content');
  return view('neutre');
}

/** Prochain instant où le temps seul change la mine (fin des 5 s de coupure, panne qui sort de la fenêtre) ; null si aucun. */
export function nextDeadline(input: IzyInput): number | null {
  const candidates: number[] = [];
  if (input.link === 'offline' && input.offlineSince !== null) {
    const at = input.offlineSince + OFFLINE_AFTER_MS;
    if (at > input.now) candidates.push(at);
  }
  if (input.inbox) {
    const failure = recentFailure(input.inbox.items, input.now, input.panneHeures);
    if (failure) candidates.push(ended(failure) + input.panneHeures * HOUR_MS);
  }
  return candidates.length > 0 ? Math.min(...candidates) : null;
}

// ---------------------------------------------------------------------------------------------------------------
// File de la bulle

/** Événements de persona.yaml (même liste que le serveur, `src/server/persona.ts`). */
export type PersonaEvent =
  | 'run_lance'
  | 'run_ok'
  | 'run_partiel'
  | 'run_panne'
  | 'run_echec'
  | 'run_a_valider'
  | 'run_a_repondre'
  | 'run_inconnu'
  | 'run_arrete'
  | 'lot_termine'
  | 'inbox_zero'
  | 'debut_journee'
  | 'debut_journee_vide'
  | 'inactivite'
  | 'cr_oublie'
  | 'lien_coupe'
  | 'lien_retabli'
  | 'persona_rechargee';

/** Statut final → événement de réplique (plan M4, section 2). EN_COURS n'a pas de fin. */
export function finishEvent(status: RunStatus): PersonaEvent | null {
  switch (status) {
    case 'OK':
      return 'run_ok';
    case 'PARTIEL':
      return 'run_partiel';
    case 'PANNE':
      return 'run_panne';
    case 'ECHEC':
    case 'TIMEOUT':
      return 'run_echec';
    case 'A_VALIDER':
      return 'run_a_valider';
    case 'A_REPONDRE':
      return 'run_a_repondre';
    case 'INCONNU':
      return 'run_inconnu';
    case 'ARRETE':
      return 'run_arrete';
    default:
      return null;
  }
}

/** Priorités : panne et échec > à valider > fin de run > lien > ambiance. */
export const PRIORITY = { failure: 4, decision: 3, finish: 2, link: 1, ambiance: 0 } as const;

const FAILING: ReadonlySet<RunStatus> = new Set(['PANNE', 'ECHEC', 'TIMEOUT']);

/** Priorité d'une réplique ; `statuses` : ceux d'une fin ou d'un lot. */
export function priorityOf(event: PersonaEvent, statuses: readonly RunStatus[] = []): number {
  if (statuses.some((s) => FAILING.has(s))) return PRIORITY.failure;
  if (statuses.includes('A_VALIDER') || statuses.includes('A_REPONDRE')) return PRIORITY.decision;
  switch (event) {
    case 'run_panne':
    case 'run_echec':
      return PRIORITY.failure;
    case 'run_a_valider':
    case 'run_a_repondre':
      return PRIORITY.decision;
    case 'run_lance':
    case 'run_ok':
    case 'run_partiel':
    case 'run_inconnu':
    case 'run_arrete':
    case 'lot_termine':
      return PRIORITY.finish;
    case 'lien_coupe':
    case 'lien_retabli':
    case 'persona_rechargee':
      return PRIORITY.link;
    default:
      return PRIORITY.ambiance;
  }
}

/** Répliques d'ambiance : jamais à moins de 2 min d'une autre réplique. */
export const AMBIANCE_EVENTS: ReadonlySet<PersonaEvent> = new Set(['debut_journee', 'debut_journee_vide', 'inactivite', 'cr_oublie', 'lien_retabli']);
export const AMBIANCE_GAP_MS = 120_000;
/** `inactivite` une fois toutes les 3 h au plus. */
export const IDLE_GAP_MS = 3 * HOUR_MS;
/** Deux fins de run ou plus dans cette fenêtre : une seule réplique `lot_termine`. */
export const BATCH_WINDOW_MS = 10_000;
/** Réplique retenue pendant que la palette est ouverte : abandonnée si elle a plus de 30 s à sa fermeture. */
export const HOLD_MAX_MS = 30_000;

/**
 * Niveau « importantes » : fins de run hors OK (ARRETE est le geste d'Arnaud, il n'en fait pas partie), A_VALIDER,
 * `cr_oublie`, lien coupé. Un lot est important s'il contient une de ces fins.
 */
export function isImportant(event: PersonaEvent, statuses: readonly RunStatus[] = []): boolean {
  switch (event) {
    case 'run_partiel':
    case 'run_panne':
    case 'run_echec':
    case 'run_a_valider':
    case 'run_a_repondre':
    case 'run_inconnu':
    case 'cr_oublie':
    case 'lien_coupe':
      return true;
    case 'lot_termine':
      return statuses.some((s) => s !== 'OK' && s !== 'ARRETE');
    default:
      return false;
  }
}

export function allowedAt(level: BubbleLevel, event: PersonaEvent, statuses: readonly RunStatus[] = []): boolean {
  if (level === 'aucune') return false;
  if (level === 'importantes') return isImportant(event, statuses);
  return true;
}

/** Durée d'affichage : 4 s + 60 ms par caractère, bornée entre 5 et 12 s. */
export function bubbleDuration(text: string): number {
  return Math.min(12_000, Math.max(5_000, 4_000 + 60 * [...text].length));
}

export interface BubbleLine {
  /** Identifiant croissant : une nouvelle réplique (même texte) relance le compte à rebours. */
  id: number;
  event: PersonaEvent;
  text: string;
  priority: number;
  /** Instant de la demande (ms). */
  at: number;
  /** Lien d'action : le CR d'un run, ou la boîte pour un lot. */
  runId: string | null;
  toInbox: boolean;
  /** Fin de run ou lot : une fin voisine (moins de 10 s) la remplace par un `lot_termine`. */
  finish: boolean;
}

export interface BubbleQueue {
  shown: BubbleLine | null;
  pending: BubbleLine | null;
  /** Dernière réplique montrée (ms) : base de la cadence d'ambiance. */
  lastShownAt: number | null;
  /** Dernière `inactivite` montrée (ms). */
  lastIdleAt: number | null;
}

export const emptyQueue = (): BubbleQueue => ({ shown: null, pending: null, lastShownAt: null, lastIdleAt: null });

function show(queue: BubbleQueue, line: BubbleLine, now: number): BubbleQueue {
  return {
    ...queue,
    shown: line,
    lastShownAt: now,
    lastIdleAt: line.event === 'inactivite' ? now : queue.lastIdleAt,
  };
}

/**
 * Cadence d'ambiance : faut-il taire cette réplique ? Une réplique d'ambiance ne passe que si rien n'est affiché,
 * rien n'attend, et la dernière réplique date de plus de 2 min ; `inactivite` au plus toutes les 3 h.
 */
export function ambianceBlocked(queue: BubbleQueue, event: PersonaEvent, now: number): boolean {
  if (!AMBIANCE_EVENTS.has(event)) return false;
  if (queue.shown || queue.pending) return true;
  if (queue.lastShownAt !== null && now - queue.lastShownAt < AMBIANCE_GAP_MS) return true;
  if (event === 'inactivite' && queue.lastIdleAt !== null && now - queue.lastIdleAt < IDLE_GAP_MS) return true;
  return false;
}

/**
 * Propose une réplique. `held` : la palette est ouverte, rien ne s'affiche, la réplique attend.
 * Une fin qui fusionne (`line.finish` et une fin déjà en bulle ou en attente) remplace celle-ci en place.
 */
export function offerLine(queue: BubbleQueue, line: BubbleLine, now: number, held = false): BubbleQueue {
  if (ambianceBlocked(queue, line.event, now)) return queue;
  if (line.finish && line.event === 'lot_termine') {
    if (queue.shown?.finish && !held) return show(queue, line, now);
    if (queue.pending?.finish) return { ...queue, pending: line };
  }
  if (!queue.shown && !held && !queue.pending) return show(queue, line, now);
  if (!queue.pending || line.priority > queue.pending.priority) return { ...queue, pending: line };
  return queue;
}

/** La réplique affichée se ferme (×, Échap, fin du compte à rebours) : celle en attente prend sa place. */
export function dismissLine(queue: BubbleQueue, now: number, held = false): BubbleQueue {
  const next = { ...queue, shown: null };
  if (held || !queue.pending) return next;
  return show({ ...next, pending: null }, queue.pending, now);
}

/** La palette se ferme : la réplique en attente s'affiche si elle a moins de 30 s, sinon elle est abandonnée. */
export function releaseLine(queue: BubbleQueue, now: number): BubbleQueue {
  if (queue.shown || !queue.pending) return queue;
  if (now - queue.pending.at > HOLD_MAX_MS) return { ...queue, pending: null };
  return show({ ...queue, pending: null }, queue.pending, now);
}

/** Bulles réglées sur « aucune » : tout se tait tout de suite. */
export const silenceQueue = (queue: BubbleQueue): BubbleQueue => ({ ...queue, shown: null, pending: null });

/** Fins récentes (moins de 10 s) gardées pour fusionner en `lot_termine`. */
export interface RecentFinish {
  at: number;
  status: RunStatus;
  runId: string;
}

export function recentFinishes(list: readonly RecentFinish[], now: number): RecentFinish[] {
  return list.filter((f) => now - f.at < BATCH_WINDOW_MS);
}
