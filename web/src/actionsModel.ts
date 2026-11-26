// Écran Actions (« Le QG d'iZy ») : calculs sans React ni DOM. Dernier résultat et run en cours par action, pré-vol
// du lancement, recharge et compte à rebours d'une action planifiée, fenêtre de la carte des passages.
import type { ActionSummary, PlannedView, RunStatus, RunSummary } from './api.ts';
import { formatAgo, formatWhen } from './format.ts';
import { matchesPattern } from './launch.ts';
import { humanize } from './text.ts';

const NBSP = ' ';

/** Runs simultanés au plus : `DEFAULT_MAX_RUNS` du CLI (src/runs/queue.ts). L'API ne dit pas si `AGENTICOS_MAX_RUNS` le change. */
export const MAX_SLOTS = 3;
/** En deçà, un passage planifié ou un run récent d'une action sans paramètre ferait doublon. */
export const DUPLICATE_WINDOW_MS = 2 * 3_600_000;
/** Carte des passages : 15 jours, dont 4 avant aujourd'hui (derniers résultats) et 10 après (prochains passages). */
export const MAP_DAYS = 15;
export const MAP_DAYS_BEFORE = 4;
/** Cases du minuteur de recharge. */
export const RECHARGE_CELLS = 12;

export interface LastResult {
  id: string;
  status: RunStatus;
  at: string;
}

export interface ActionActivity {
  /** Dernier run fini de l'action, suites exclues (comme `planned.lastRun`). */
  last: LastResult | null;
  /** Run EN_COURS de l'action (suite comprise : le CLI refuse un doublon) ; le premier vu, en file ou non. */
  running: RunSummary | null;
}

const EMPTY: ActionActivity = { last: null, running: null };

/** Activité de chaque action, depuis une liste de runs du plus récent au plus ancien (`/api/runs`). */
export function activityByAction(runs: readonly RunSummary[]): Map<string, ActionActivity> {
  const map = new Map<string, ActionActivity>();
  for (const run of runs) {
    const current = map.get(run.actionId) ?? { ...EMPTY };
    if (run.status === 'EN_COURS') {
      if (!current.running || (current.running.queued && !run.queued)) current.running = run;
    } else if (!current.last && !run.parentRunId) {
      current.last = { id: run.id, status: run.status, at: run.endedAt ?? run.createdAt };
    }
    map.set(run.actionId, current);
  }
  return map;
}

export const activityOf = (map: Map<string, ActionActivity>, id: string): ActionActivity => map.get(id) ?? EMPTY;

/**
 * Action qu'on lance d'un formulaire ou de la palette : ni déclencheur cloud (il se lit, il ne se lance pas), ni action qui
 * reçoit des questions (#30, `questionsOnly` : elle ne part que par « Envoyer à… » depuis le CR d'un autre run).
 */
export const isLaunchable = (action: Pick<ActionSummary, 'runner' | 'questionsOnly'>): boolean =>
  action.runner !== 'cloud-trigger' && action.questionsOnly !== true;

/** Dernier résultat connu : le plus récent du Planificateur (journal hérité compris) et de la liste des runs. */
export function lastResultOf(action: ActionSummary, activity: ActionActivity): LastResult | null {
  const planned = action.planned?.lastRun ?? null;
  const fromList = activity.last;
  if (!planned) return fromList;
  const plannedResult = { id: planned.id, status: planned.status, at: planned.at };
  if (!fromList) return plannedResult;
  return Date.parse(fromList.at) > Date.parse(planned.at) ? fromList : plannedResult;
}

// ---------- Pré-vol ----------

export type CheckState = 'ok' | 'warn' | 'ko';

export interface PreflightCheck {
  key: 'required' | 'format' | 'duplicate' | 'slot' | 'subject';
  state: CheckState;
  text: string;
  /** Run en cause (doublon en cours), pour un lien. */
  runId?: string;
}

type Param = ActionSummary['params'][number];

export interface PreflightInput {
  params: readonly Param[];
  values: Readonly<Record<string, string>>;
  /** Run EN_COURS de cette action. */
  running: RunSummary | null;
  /** Runs EN_COURS démarrés (hors file), toutes actions. */
  activeCount: number;
  planned: PlannedView | null | undefined;
  last: LastResult | null;
  now: number;
}

const names = (list: readonly Param[]): string => list.map((param) => humanize(param.name)).join(', ');

/**
 * Quatre vérifications avant le lancement (DESIGN.md, « Pré-vol ») : paramètres obligatoires remplis, format des
 * valeurs, doublon (run de l'action en cours, passage planifié ou run sans paramètre de moins de 2 h), créneau libre.
 * Le pré-vol informe : il ne bloque rien, le serveur fait foi.
 */
export function preflight({ params, values, running, activeCount, planned, last, now }: PreflightInput): PreflightCheck[] {
  const filled = (param: Param): boolean => (values[param.name] ?? '').trim() !== '';

  const required = params.filter((param) => param.required);
  const missing = required.filter((param) => !filled(param));
  const requiredCheck: PreflightCheck =
    required.length === 0
      ? { key: 'required', state: 'ok', text: 'Aucun paramètre obligatoire' }
      : {
          key: 'required',
          state: missing.length === 0 ? 'ok' : 'ko',
          text:
            `Paramètres obligatoires : ${required.length - missing.length} sur ${required.length} rempli${required.length > 1 ? 's' : ''}` +
            (missing.length > 0 ? ` ; à remplir : ${names(missing)}` : ''),
        };

  const patterned = params.filter((param) => param.pattern);
  const checked = patterned.filter(filled);
  const wrong = checked.filter((param) => !matchesPattern(param.pattern ?? '', values[param.name] ?? ''));
  const formatCheck: PreflightCheck =
    patterned.length === 0
      ? { key: 'format', state: 'ok', text: 'Aucun format imposé' }
      : wrong.length > 0
        ? { key: 'format', state: 'ko', text: `Format à reprendre : ${names(wrong)} ne respecte pas le motif attendu` }
        : checked.length === 0
          ? { key: 'format', state: 'ok', text: `Format vérifié à la saisie : ${names(patterned)}` }
          : { key: 'format', state: 'ok', text: `Format respecté : ${names(checked)}` };

  const next = planned?.nextRunAt ? Date.parse(planned.nextRunAt) : Number.NaN;
  const soon = Number.isFinite(next) && next >= now && next - now < DUPLICATE_WINDOW_MS;
  const lastAt = last ? Date.parse(last.at) : Number.NaN;
  const recent = params.length === 0 && Number.isFinite(lastAt) && now - lastAt < DUPLICATE_WINDOW_MS;
  let duplicate: PreflightCheck;
  if (running) {
    duplicate = {
      key: 'duplicate',
      state: 'ko',
      text: `Un run de cette action est déjà ${running.queued ? 'en file' : 'en cours'} : un second lancement serait refusé`,
      runId: running.id,
    };
  } else if (soon && planned?.nextRunAt) {
    duplicate = { key: 'duplicate', state: 'warn', text: `Passage planifié ${formatWhen(planned.nextRunAt, now)} : lancer maintenant ferait doublon` };
  } else if (recent && last) {
    duplicate = { key: 'duplicate', state: 'warn', text: `Dernier run ${formatAgo(last.at, now)} : lancer maintenant ferait doublon` };
  } else if (planned?.nextRunAt) {
    duplicate = { key: 'duplicate', state: 'ok', text: `Pas de doublon : prochain passage ${formatWhen(planned.nextRunAt, now)}` };
  } else {
    duplicate = { key: 'duplicate', state: 'ok', text: 'Pas de doublon : aucun run de cette action en cours' };
  }

  const free = activeCount < MAX_SLOTS;
  const slot: PreflightCheck = {
    key: 'slot',
    state: free ? 'ok' : 'warn',
    text: `Agents au travail : ${Math.min(activeCount, MAX_SLOTS)} sur ${MAX_SLOTS}, ${free ? 'un créneau est libre' : 'le run attendra en file'}`,
  };

  return [requiredCheck, formatCheck, duplicate, slot];
}

export const preflightReady = (checks: readonly PreflightCheck[]): boolean => checks.every((check) => check.state === 'ok');

// ---------- Action planifiée ----------

/** Part écoulée entre le dernier déclenchement et le prochain passage (0 à 1) ; null sans les deux dates. */
export function recharge(planned: PlannedView, now: number): number | null {
  const last = planned.lastTaskRunAt ? Date.parse(planned.lastTaskRunAt) : Number.NaN;
  const next = planned.nextRunAt ? Date.parse(planned.nextRunAt) : Number.NaN;
  if (!Number.isFinite(last) || !Number.isFinite(next) || next <= last) return null;
  return Math.max(0, Math.min(1, (now - last) / (next - last)));
}

/** Compte à rebours court : « 12 min », « 5 h 08 », « 3 j 22 h », « maintenant ». */
export function countdown(iso: string, now: number): string {
  const time = Date.parse(iso);
  if (!Number.isFinite(time)) return '—';
  const minutes = Math.ceil((time - now) / 60_000);
  if (minutes <= 0) return 'maintenant';
  if (minutes < 60) return `${minutes}${NBSP}min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return `${hours}${NBSP}h${NBSP}${String(minutes % 60).padStart(2, '0')}`;
  return `${Math.floor(hours / 24)}${NBSP}j${NBSP}${hours % 24}${NBSP}h`;
}

export interface MapWindow {
  start: number;
  end: number;
  /** Début (minuit local) de chaque jour. */
  days: Date[];
  /** Indice d'aujourd'hui dans `days`. */
  today: number;
}

/** Fenêtre de la carte : 15 jours de minuit à minuit (heure locale), aujourd'hui en cinquième colonne. */
export function mapWindow(now: number): MapWindow {
  const first = new Date(now);
  first.setHours(0, 0, 0, 0);
  first.setDate(first.getDate() - MAP_DAYS_BEFORE);
  const days = Array.from({ length: MAP_DAYS + 1 }, (_, index) => {
    const day = new Date(first);
    day.setDate(first.getDate() + index);
    return day;
  });
  const end = days.pop() as Date;
  return { start: first.getTime(), end: end.getTime(), days, today: MAP_DAYS_BEFORE };
}

/** Position d'un instant dans la fenêtre, en pour cent ; null hors fenêtre. */
export function mapPosition(frame: MapWindow, time: number): number | null {
  if (!Number.isFinite(time) || time < frame.start || time > frame.end) return null;
  return ((time - frame.start) / (frame.end - frame.start)) * 100;
}
