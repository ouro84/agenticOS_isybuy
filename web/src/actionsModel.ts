// Écran Lancer (ancien écran Actions, « Le QG d'iZy » ; #131) : calculs sans React ni DOM. Dernier résultat et run en
// cours par action, vérifications « Avant de lancer », recharge et compte à rebours d'une action planifiée, fenêtre de la
// carte des passages, blocs de la liste.
import type { ActionsJourney, ActionSummary, PlannedView, RunStatus, RunSummary } from './api.ts';
import { formatAgo, formatWhen, plural, statusLabel } from './format.ts';
import { matchesPattern } from './launch.ts';
import { currentProvider, isOsProvider, providerLabel } from './provider.ts';
import { humanize, normalizeText } from './text.ts';

const NBSP = ' ';

/** Runs simultanés au plus : `DEFAULT_MAX_RUNS` du CLI (src/runs/queue.ts). L'API ne dit pas si `IZY_OS_MAX_RUNS` le change. */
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
 * reçoit des questions (#30, `questionsOnly` : elle ne part que par « Envoyer à… » depuis le CR d'un autre run), ni action du
 * rôle proposition-notion (#38 : titre et Jira viennent du sujet, le lancement passe par sa page).
 */
export const isLaunchable = (action: Pick<ActionSummary, 'runner' | 'questionsOnly' | 'providesProposal'>): boolean =>
  action.runner !== 'cloud-trigger' && action.questionsOnly !== true && action.providesProposal !== true;

/** Dernier résultat connu : le plus récent du Planificateur et de la liste des runs. */
export function lastResultOf(action: ActionSummary, activity: ActionActivity): LastResult | null {
  const planned = action.planned?.lastRun ?? null;
  const fromList = activity.last;
  if (!planned) return fromList;
  const plannedResult = { id: planned.id, status: planned.status, at: planned.at };
  if (!fromList) return plannedResult;
  return Date.parse(fromList.at) > Date.parse(planned.at) ? fromList : plannedResult;
}

// ---------- Avant de lancer ----------

export type CheckState = 'ok' | 'warn' | 'ko';

export interface LaunchCheck {
  key: 'required' | 'format' | 'duplicate' | 'slot' | 'missed';
  state: CheckState;
  text: string;
  /** Run en cause (doublon en cours), pour un lien. */
  runId?: string;
}

type Param = ActionSummary['params'][number];

export interface LaunchCheckInput {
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
 * Vérifications « Avant de lancer » (#131, ancien pré-vol) : paramètres obligatoires remplis, format des valeurs, doublon
 * (run de l'action en cours, passage planifié ou run sans paramètre de moins de 2 h), créneau libre, et un passage planifié
 * manqué quand il y en a un. Elles informent : rien n'est bloqué, le serveur fait foi. L'écran n'en montre que les
 * avertissements (`launchWarnings`).
 */
export function launchChecks({ params, values, running, activeCount, planned, last, now }: LaunchCheckInput): LaunchCheck[] {
  const filled = (param: Param): boolean => (values[param.name] ?? '').trim() !== '';

  const required = params.filter((param) => param.required);
  const missing = required.filter((param) => !filled(param));
  const requiredCheck: LaunchCheck =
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
  const formatCheck: LaunchCheck =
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
  let duplicate: LaunchCheck;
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
  const slot: LaunchCheck = {
    key: 'slot',
    state: free ? 'ok' : 'warn',
    text: `Agents au travail : ${Math.min(activeCount, MAX_SLOTS)} sur ${MAX_SLOTS}, ${free ? 'un créneau est libre' : 'le run attendra en file'}`,
  };

  const checks = [requiredCheck, formatCheck, duplicate, slot];
  if (planned?.missed) {
    checks.push({
      key: 'missed',
      state: 'warn',
      text: `Passage planifié manqué ${formatWhen(planned.missed.at, now)}, code ${planned.missed.code} : aucun run n’a suivi`,
    });
  }
  return checks;
}

/** Ce que « Avant de lancer » affiche : les seuls points qui ne sont pas verts, dans l'ordre des vérifications. */
export const launchWarnings = (checks: readonly LaunchCheck[]): LaunchCheck[] => checks.filter((check) => check.state !== 'ok');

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

// ---------- Défaut récent (#79, ADR-0034) ----------

/** Un défaut compte pendant 14 jours : un échec, un arrêt ou un passage manqué plus ancien se lit dans l'historique. */
export const RECENT_DEFECT_MS = 14 * 86_400_000;

/** Statuts d'un dernier résultat qui demandent un regard ; `A_VALIDER`, `A_REPONDRE` et `PARTIEL` relèvent de la boîte CR. */
const DEFECT_STATUSES: ReadonlySet<RunStatus> = new Set<RunStatus>(['PANNE', 'ECHEC', 'TIMEOUT', 'ARRETE', 'INCONNU']);

export interface Defect {
  at: string;
  reason: 'echec' | 'passage-manque';
  /** Run en cause pour un échec ; null pour un passage manqué (aucun run n'a suivi). */
  runId: string | null;
}

const isRecent = (time: number, now: number): boolean => Number.isFinite(time) && now - time < RECENT_DEFECT_MS;

/**
 * Défaut récent d'une action (bloc « À regarder ») : dernier résultat en défaut ou passage manqué, de moins de 14 jours.
 * Un résultat plus récent qui n'est pas un défaut l'efface ; entre deux défauts, le plus récent est rendu.
 */
export function recentDefect(action: ActionSummary, activity: ActionActivity, now: number): Defect | null {
  const last = lastResultOf(action, activity);
  const lastAt = last ? Date.parse(last.at) : Number.NaN;
  const found: Defect[] = [];
  if (last && DEFECT_STATUSES.has(last.status) && isRecent(lastAt, now)) {
    found.push({ at: last.at, reason: 'echec', runId: last.id });
  }
  const missed = action.planned?.missed ?? null;
  if (missed) {
    const missedAt = Date.parse(missed.at);
    // Un run fini après le passage manqué le remplace : défaut (déjà retenu ci-dessus) ou résultat sain.
    const superseded = Number.isFinite(lastAt) && lastAt > missedAt;
    if (isRecent(missedAt, now) && !superseded) found.push({ at: missed.at, reason: 'passage-manque', runId: null });
  }
  let best: Defect | null = null;
  for (const defect of found) {
    if (!best || Date.parse(defect.at) > Date.parse(best.at)) best = defect;
  }
  return best;
}

// ---------- Filtres de l'écran ----------

export interface ActionFilters {
  /** Recherche : chaque mot dans le libellé, l'id, le fournisseur ou la description. */
  q: string;
  /** Fournisseur exact (`ActionSummary.provider`), ou chaîne vide. */
  provider: string;
  /** « Planifiées » seulement (`planned=1`). */
  planned: boolean;
}

export const EMPTY_ACTION_FILTERS: ActionFilters = { q: '', provider: '', planned: false };

export function parseActionFilters(search: string): ActionFilters {
  const params = new URLSearchParams(search);
  return {
    q: (params.get('q') ?? '').slice(0, 200),
    provider: currentProvider((params.get('provider') ?? '').trim()),
    planned: params.get('planned') === '1',
  };
}

/** Query string canonique (sans « ? »), vide quand aucun filtre n'est posé. */
export function toActionSearch(filters: ActionFilters): string {
  const params = new URLSearchParams();
  if (filters.q) params.set('q', filters.q);
  if (filters.provider) params.set('provider', filters.provider);
  if (filters.planned) params.set('planned', '1');
  return params.toString();
}

/** Clés de query string qui portent les filtres de l'écran ; toutes les autres sont à des écrans voisins. */
const FILTER_KEYS = ['q', 'provider', 'planned'] as const;

/**
 * Query string (sans « ? ») de l'URL courante avec les filtres posés, toutes les autres clés conservées : `?sujet=<id>`
 * (« Lancer l'étape ») et `?from=<runId>` (« Ouvrir le formulaire ») sont lues plus tard par le formulaire de lancement
 * et ne doivent jamais être effacées par l'écran des filtres. Les clés de filtre sont retirées puis réécrites à la suite.
 */
export function mergeActionSearch(currentSearch: string, filters: ActionFilters): string {
  const params = new URLSearchParams(currentSearch);
  for (const key of FILTER_KEYS) params.delete(key);
  for (const [key, value] of new URLSearchParams(toActionSearch(filters))) params.set(key, value);
  return params.toString();
}

/**
 * Query string à écrire (avec « ? », ou chaîne vide pour « aucune »), ou `null` quand l'URL dit déjà ces filtres : on
 * n'appelle `replaceState` que sur une vraie différence, et jamais pour réencoder une clé étrangère.
 */
export function nextActionUrlSearch(currentSearch: string, filters: ActionFilters): string | null {
  if (toActionSearch(parseActionFilters(currentSearch)) === toActionSearch(filters)) return null;
  const merged = mergeActionSearch(currentSearch, filters);
  return merged ? `?${merged}` : '';
}

/**
 * URL → écran : les filtres que l'URL impose à l'écran, ou `null` quand elle dit déjà ce que l'écran montre (le champ de
 * recherche garde ses espaces de bord, l'URL non). Sert aux liens internes et à précédent/suivant, qui changent l'URL
 * sans passer par l'écran.
 */
export function actionFiltersFromUrl(search: string, current: ActionFilters): ActionFilters | null {
  const parsed = parseActionFilters(search);
  return toActionSearch(parsed) === toActionSearch({ ...current, q: current.q.trim() }) ? null : parsed;
}

/** Même règle que la palette : chaque mot tapé se trouve dans le texte de l'action, sans accents ni casse. */
export function matchesActionFilters(action: ActionSummary, filters: ActionFilters): boolean {
  if (filters.provider && action.provider !== filters.provider) return false;
  if (filters.planned && !action.planned) return false;
  const terms = normalizeText(filters.q).split(/\s+/).filter(Boolean);
  if (terms.length === 0) return true;
  const haystack = normalizeText(
    `${action.label} ${action.id} ${action.provider} ${providerLabel(action.provider)} ${action.description ?? ''}`,
  );
  return terms.every((term) => haystack.includes(term));
}

// ---------- Blocs ----------

/**
 * Action de maintenance (#131) : une action d'iZy OS lui-même, ou une action qui lit l'état d'une autre (`state_of`, l'état
 * du brief par exemple). Elle se range dans « Maintenance », repliée : Arnaud ne la lance pas pour son travail.
 */
export const isMaintenance = (action: Pick<ActionSummary, 'provider' | 'stateOf'>): boolean =>
  isOsProvider(action.provider) || (action.stateOf ?? null) !== null;

export type ActionBlockKind = 'a-regarder' | 'parcours' | 'a-la-demande' | 'planifiees' | 'maintenance';

export interface ActionBlockEntry {
  action: ActionSummary;
  /** Étape qui porte l'action dans ce bloc (bloc parcours seulement). */
  step: { id: string; label: string } | null;
  /** Autres étapes qui portent l'action, au libellé « Étape, parcours X ». */
  alsoIn: string[];
  /** Bloc « À regarder » seulement. */
  defect: Defect | null;
}

export interface ActionBlock {
  /** `a-regarder`, `parcours:<id>`, `a-la-demande`, `planifiees`, `maintenance`. */
  key: string;
  kind: ActionBlockKind;
  label: string;
  /** Bloc parcours : une entrée par étape qui porte une action lançable, dans l'ordre des étapes. */
  entries: ActionBlockEntry[];
}

export interface ActionBlocksInput {
  /** Actions déjà filtrées ; les non lançables sont écartées par la fonction. */
  actions: readonly ActionSummary[];
  journeys: readonly ActionsJourney[];
  activity: Map<string, ActionActivity>;
  now: number;
  /** `q`, `provider` ou `planned` posé : pas de bloc « À regarder ». */
  filtering: boolean;
}

const nextPassageOf = (action: ActionSummary): number => {
  const time = action.planned?.nextRunAt ? Date.parse(action.planned.nextRunAt) : Number.NaN;
  return Number.isFinite(time) ? time : Number.POSITIVE_INFINITY;
};

/**
 * Blocs de l'écran Lancer (#131), dans l'ordre de lecture : « À regarder » (défaut récent, absent sous filtre), un bloc par
 * parcours (seulement les étapes qui portent une action lançable : un jalon n'a rien à lancer), « À la demande » (ni
 * planifiée, ni portée par une étape, ni de maintenance), puis les deux blocs que l'écran replie : « Planifiées »
 * (toutes les actions planifiées, prochain passage croissant) et « Maintenance » (`isMaintenance`, ordre du registre).
 * Une action peut sortir dans plusieurs blocs (étapes, Planifiées, Maintenance) ; les blocs vides sont omis.
 */
export function actionBlocks({ actions, journeys, activity, now, filtering }: ActionBlocksInput): ActionBlock[] {
  const launchable = actions.filter(isLaunchable);
  const byId = new Map(launchable.map((action) => [action.id, action]));

  const carriers = new Map<string, { journey: ActionsJourney; step: ActionsJourney['steps'][number] }[]>();
  for (const journey of journeys) {
    for (const step of journey.steps) {
      if (!step.actionId) continue;
      const list = carriers.get(step.actionId) ?? [];
      list.push({ journey, step });
      carriers.set(step.actionId, list);
    }
  }

  const plain = (action: ActionSummary): ActionBlockEntry => ({ action, step: null, alsoIn: [], defect: null });
  const blocks: ActionBlock[] = [];

  if (!filtering) {
    const watched = launchable
      .map((action) => ({ action, defect: recentDefect(action, activityOf(activity, action.id), now) }))
      .filter((item): item is { action: ActionSummary; defect: Defect } => item.defect !== null)
      .sort((a, b) => Date.parse(b.defect.at) - Date.parse(a.defect.at));
    if (watched.length > 0) {
      blocks.push({
        key: 'a-regarder',
        kind: 'a-regarder',
        label: 'À regarder',
        entries: watched.map(({ action, defect }) => ({ ...plain(action), defect })),
      });
    }
  }

  for (const journey of journeys) {
    const entries: ActionBlockEntry[] = [];
    for (const step of journey.steps) {
      const action = step.actionId ? byId.get(step.actionId) : undefined;
      if (!action) continue;
      const stop = { id: step.id, label: step.label };
      const alsoIn = (carriers.get(action.id) ?? [])
        .filter((carrier) => carrier.journey !== journey || carrier.step !== step)
        .map((carrier) => `${carrier.step.label}, parcours ${carrier.journey.label}`);
      entries.push({ action, step: stop, alsoIn, defect: null });
    }
    if (entries.length > 0) blocks.push({ key: `parcours:${journey.id}`, kind: 'parcours', label: journey.label, entries });
  }

  const onDemand = launchable.filter((action) => !action.planned && !carriers.has(action.id) && !isMaintenance(action));
  if (onDemand.length > 0) {
    blocks.push({ key: 'a-la-demande', kind: 'a-la-demande', label: 'À la demande', entries: onDemand.map(plain) });
  }

  const scheduled = launchable
    .filter((action) => action.planned)
    .sort((a, b) => {
      const x = nextPassageOf(a);
      const y = nextPassageOf(b);
      return x === y ? a.label.localeCompare(b.label, 'fr') : x < y ? -1 : 1;
    });
  if (scheduled.length > 0) {
    blocks.push({ key: 'planifiees', kind: 'planifiees', label: 'Planifiées', entries: scheduled.map(plain) });
  }

  const upkeep = launchable.filter(isMaintenance);
  if (upkeep.length > 0) {
    blocks.push({ key: 'maintenance', kind: 'maintenance', label: 'Maintenance', entries: upkeep.map(plain) });
  }
  return blocks;
}

// ---------- Textes écrits ----------

/** « Échec · il y a 3 j », « Jamais lancée » : le dernier résultat, écrit au lieu d'être confié à une couleur. */
export function lastPassageText(result: LastResult | null, now: number): string {
  return result ? `${statusLabel(result.status)} · ${formatAgo(result.at, now)}` : 'Jamais lancée';
}

/** Prochain passage daté d'une liste d'actions planifiées (tâche active, date à venir) ; null sans passage prévu. */
function soonest(actions: readonly ActionSummary[], now: number): { action: ActionSummary; at: string } | null {
  let best: { action: ActionSummary; at: string } | null = null;
  let bestTime = Number.POSITIVE_INFINITY;
  for (const action of actions) {
    const planned = action.planned;
    if (!planned || planned.state === 'Disabled' || !planned.nextRunAt) continue;
    const time = Date.parse(planned.nextRunAt);
    if (Number.isFinite(time) && time >= now && time < bestTime) {
      best = { action, at: planned.nextRunAt };
      bestTime = time;
    }
  }
  return best;
}

/** Bandeau replié de la carte des passages : « Carte des passages · 3 planifiées, prochain passage dans 12 min ». */
export function passMapSummary(actions: readonly ActionSummary[], now: number): string {
  const scheduled = actions.filter((action) => action.planned);
  if (scheduled.length === 0) return 'Carte des passages · aucune planifiée';
  const next = soonest(scheduled, now);
  const head = `Carte des passages · ${plural(scheduled.length, 'planifiée', 'planifiées')}`;
  if (!next) return `${head}, aucun passage prévu`;
  const left = countdown(next.at, now);
  return left === 'maintenant' ? `${head}, prochain passage maintenant` : `${head}, prochain passage dans ${left}`;
}

/** Bandeau replié du bloc Planifiées (#131) : « 11 actions · la prochaine dans 16 min : Sonde d'agenda ». */
export function scheduledSummary(actions: readonly ActionSummary[], now: number): string {
  const head = plural(actions.length, 'action', 'actions');
  const next = soonest(actions, now);
  if (!next) return `${head} · aucun passage prévu`;
  const left = countdown(next.at, now);
  return `${head} · la prochaine ${left === 'maintenant' ? 'maintenant' : `dans ${left}`} : ${next.action.label}`;
}

/**
 * Ligne discrète de la fiche (#231, D479) : une valeur de poste facultative non réglée et ce qu'elle a retiré de l'action.
 * Ni erreur ni avertissement : l'action se lance sans ces dossiers ni ces règles.
 */
export function stationOmittedText(entry: NonNullable<ActionSummary['stationOmitted']>[number]): string {
  const parts = [
    entry.addDirs > 0 ? plural(entry.addDirs, 'dossier', 'dossiers') : null,
    entry.allowedTools > 0 ? plural(entry.allowedTools, 'règle d’outil', 'règles d’outil') : null,
  ].filter(Boolean);
  const what = parts.length > 0 ? `${parts.join(' et ')} en moins pour l’agent` : 'rien de retiré';
  // Valeur de l'OS (#51, ADR-0066) : son dossier naît au premier run ou au premier sujet du poste.
  if (entry.name.startsWith('os.')) return `Dossier ${entry.name} d’iZy OS pas encore créé : ${what}.`;
  return `Valeur de poste ${entry.name} non réglée (facultative) : ${what}.`;
}
