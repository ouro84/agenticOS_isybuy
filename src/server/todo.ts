// To-do Notion côté serveur (#37, ADR-0030) : la lecture du cache `todo.json` du dernier run valide de l'action qui
// fournit la to-do (`fournit: todo`) et son rafraîchissement par le launcher sont ceux de `ProvidedFeed`
// (src/server/feed.ts, #194, ADR-0055) ; ce service ne garde que « Suivre » : il crée un sujet par `agenticos sujet new`.
// Il n'écrit aucun fichier : le worker écrit `todo.json`, le CLI écrit `sujets/` (ADR-0010). `todo.json` est une donnée
// synchronisée, donc revalidée à chaque lecture (ADR-0015) ; « Suivre » ne prend que des valeurs du cache courant,
// jamais celles du corps de la requête.

import type { Registry } from '../registry/schema.ts';
import { MAX_TODO_BLOCK_BYTES, notionPageId, parseTodoFile, TODO_FILE } from '../runs/todo.ts';
import type { TodoItem } from '../runs/todo.ts';
import { ProvidedFeed, readCacheFile } from './feed.ts';
import type { FeedReply } from './feed.ts';
import { gatedOutcome, LaunchGate } from './launch-gate.ts';
import type { Launcher } from './launcher.ts';
import type { RunIndex } from './index.ts';
import type { ScheduleReader } from './schedule.ts';
import { notionLookup } from './subjects.ts';
import type { SubjectIndex } from './subjects.ts';
import { pendingNotionPages } from './subject-service.ts';
import { slugify } from '../subjects/store.ts';

// Ces délais vivent avec la lecture bornée, dans feed.ts ; ils restent importables d'ici.
export { TODO_FRESH_MS, TODO_SLOT_MS, TODO_STARTING_MS } from './feed.ts';

/** Suffixes essayés quand le slug d'un titre est déjà pris : `-2` à `-9` (ADR-0030). */
export const MAX_SLUG_SUFFIX = 9;
/** Taille maximale lue d'un todo.json (le bloc de l'agent plafonne à 256 Ko ; le fichier est plus petit). */
const MAX_TODO_FILE_BYTES = 2 * MAX_TODO_BLOCK_BYTES;

export interface TodoReply {
  status: 200 | 201 | 202 | 400 | 404 | 409 | 422 | 429 | 500 | 503;
  body: Record<string, unknown>;
}

export type TodoView =
  | { available: false }
  | {
    available: true;
    actionId: string;
    items: (TodoItem & { subjectId: string | null })[];
    truncated: boolean;
    readAt: string | null;
    cacheRunId: string | null;
    runningRunId: string | null;
    /** Début du run de lecture en cours (ISO) ; null sans lecture en cours. */
    runningSince: string | null;
    lastFailure: { runId: string; at: string; status: string } | null;
    /** Parcours déclarés ; `first` et `last` : libellés de la première et de la dernière étape (null sans étape). */
    journeys: { id: string; label: string; stepCount: number; first: string | null; last: string | null }[];
  };

export interface TodoOptions {
  /** Registre courant (`LiveRegistry.current` en production) : l'action est retrouvée par son rôle, jamais par son id. */
  registry: () => { registry: Pick<Registry, 'actions' | 'journeys'> };
  /** `report` : CR d'un run final, pour la page Notion créée mais pas encore rattachée à un sujet (D162). */
  index: Pick<RunIndex, 'list'> & Partial<Pick<RunIndex, 'get' | 'ingest' | 'report'>>;
  subjects: Pick<SubjectIndex, 'current'>;
  launch: Launcher;
  /** Plafond de lancements en vol partagé avec les routes (MAX_IN_FLIGHT, 429) ; un plafond propre par défaut. */
  gate?: LaunchGate;
  /** Registre transmis au CLI : celui du serveur, jamais choisi par une requête. */
  registryFile: string;
  /** Planificateur (ADR-0018) : lu au démarrage pour reporter la lecture hors d'un créneau de routine. */
  schedule?: Pick<ScheduleReader, 'refresh' | 'current'>;
  now?: () => number;
  /** Arme un minuteur et rend sa fonction d'annulation ; `setTimeout` (sans retenir le process) par défaut. */
  setTimer?: (callback: () => void, ms: number) => () => void;
  /**
   * Lecture de `todo.json` d'un run : `sig` change quand le fichier change ; null si absent. Le fichier n'est lu que si
   * `sig` diffère de `knownSig` (sinon `raw` est omis). Injectable (tests).
   */
  readTodo?: (folder: string, knownSig?: string) => { sig: string; raw?: unknown } | null;
  log?: (line: string) => void;
}

/** Lecture réelle : `stat` d'abord, lecture seulement si la signature change ; taille bornée à la lecture, JSON illisible = absent (le run n'est plus candidat). */
export function readTodoFile(folder: string, knownSig?: string): { sig: string; raw?: unknown } | null {
  return readCacheFile(folder, TODO_FILE, MAX_TODO_FILE_BYTES, knownSig);
}

/** Contenu du cache : revalidé par `parseTodoFile` ; un fichier sans liste valide n'est pas un cache. */
interface TodoCache { items: TodoItem[]; truncated: boolean }

const parseTodoCache = (raw: unknown): TodoCache | null => {
  const parsed = parseTodoFile(raw);
  return parsed.list ? { items: parsed.list.items, truncated: parsed.list.truncated } : null;
};

export class TodoService {
  private readonly options: TodoOptions;
  private readonly gate: LaunchGate;
  private readonly feed: ProvidedFeed<TodoCache>;
  private readonly following = new Set<string>();

  constructor(options: TodoOptions) {
    this.options = options;
    // Une seule porte pour « Rafraîchir » et « Suivre » : ils comptent comme un clic « Lancer ».
    this.gate = options.gate ?? new LaunchGate();
    this.feed = new ProvidedFeed<TodoCache>({
      role: 'todo',
      file: TODO_FILE,
      maxBytes: MAX_TODO_FILE_BYTES,
      parse: parseTodoCache,
      label: 'to-do Notion',
      noActionError: 'aucune action ne fournit la to-do',
      registry: options.registry,
      index: options.index,
      launch: options.launch,
      gate: this.gate,
      registryFile: options.registryFile,
      ...(options.schedule !== undefined && { schedule: options.schedule }),
      ...(options.now !== undefined && { now: options.now }),
      ...(options.setTimer !== undefined && { setTimer: options.setTimer }),
      ...(options.readTodo !== undefined && { read: options.readTodo }),
      ...(options.log !== undefined && { log: options.log }),
    });
  }

  /** Mémo du cache de lecture (celui du `ProvidedFeed`) : la suite de tests de la to-do en vérifie la purge. */
  get memo() {
    return this.feed.memo;
  }

  /** Action qui fournit la to-do, trouvée par son rôle ; null sans elle (aucun écran, aucune route en erreur). */
  action() {
    return this.feed.action();
  }

  /** « Rafraîchir » : lance l'action sans paramètre ; un run déjà en cours n'en crée pas un second. */
  refresh = (): Promise<FeedReply> => this.feed.refresh();
  /** Lecture du démarrage (ADR-0030), reportée hors d'un créneau planifié ; ne lève jamais. */
  startupRefresh = (): Promise<void> => this.feed.startupRefresh();
  /** Fermeture du serveur : plus de lecture, minuteur arrêté. */
  stop = (): void => this.feed.stop();

  /**
   * Sujet qui suit une page : par le champ `notion` (ADR-0030), sinon (D162) par la page Notion qu'un sujet à l'état
   * `a-rattacher` attend : « Suivre » mène alors à ce sujet et ne crée rien.
   */
  private subjectLookup(): (url: string) => string | null {
    const snapshot = this.options.subjects.current();
    const byNotion = notionLookup(snapshot);
    const pending = pendingNotionPages(this.options.registry().registry.actions, { index: this.options.index, subjects: this.options.subjects });
    return (url) => {
      const found = byNotion(url)?.id;
      if (found !== undefined) return found;
      const page = notionPageId(url);
      return page === null ? null : pending.get(page) ?? null;
    };
  }

  /** Ce que GET /api/todo rend ; jamais d'exception. */
  view(): TodoView {
    const current = this.feed.current();
    if (current === null) return { available: false };
    const subjectOf = this.subjectLookup();
    return {
      available: true,
      ...current.state,
      items: (current.data?.items ?? []).map((item) => ({ ...item, subjectId: subjectOf(item.url) })),
      truncated: current.data?.truncated ?? false,
      journeys: (this.options.registry().registry.journeys ?? []).map((journey) => ({
        id: journey.id, label: journey.label, stepCount: journey.steps.length,
        first: journey.steps[0]?.label ?? null, last: journey.steps[journey.steps.length - 1]?.label ?? null,
      })),
    };
  }

  // --- Suivre --------------------------------------------------------------------------------------------------

  /**
   * « Suivre » : l'item est retrouvé par son URL exacte dans le cache courant ; titre, URL et clé Jira viennent de là,
   * jamais du corps. Déjà suivi → l'id du sujet existant. Création par `agenticos sujet new` (le CLI revalide tout) ;
   * slug pris → `--id=<slug>-2` à `-9`, puis 409.
   */
  async follow(url: string, journeyId?: string): Promise<TodoReply> {
    const current = this.feed.current();
    if (current === null) return { status: 404, body: { error: 'aucune action ne fournit la to-do' } };
    const item = current.data?.items.find((candidate) => candidate.url === url);
    if (!item) return { status: 404, body: { error: 'item absent de la to-do courante' } };
    const existing = this.subjectLookup()(item.url);
    if (existing !== null) return { status: 200, body: { subjectId: existing, existing: true } };

    const journeys = this.options.registry().registry.journeys ?? [];
    if (journeys.length === 0) return { status: 409, body: { error: 'aucun parcours déclaré au registre : un sujet ne peut pas être créé' } };
    let chosen: string;
    if (journeys.length === 1) {
      chosen = journeys[0]!.id;
      if (journeyId !== undefined && journeyId !== chosen) return { status: 400, body: { error: 'parcours inconnu' } };
    } else {
      if (journeyId === undefined) return { status: 400, body: { error: 'parcours attendu : plusieurs parcours sont déclarés' } };
      if (!journeys.some((journey) => journey.id === journeyId)) return { status: 400, body: { error: 'parcours inconnu' } };
      chosen = journeyId;
    }

    // Deux clics sur la même ligne : le second ne crée pas un doublon `-2`.
    // Verrou par page (deux URL d'une même page Notion se verrouillent mutuellement), sinon par URL.
    const lock = notionPageId(item.url) ?? item.url;
    if (this.following.has(lock)) return { status: 409, body: { error: 'création déjà en cours pour cet item' } };
    this.following.add(lock);
    try {
      return await this.create(item, chosen);
    } finally {
      this.following.delete(lock);
    }
  }

  private async create(item: TodoItem, journeyId: string): Promise<TodoReply> {
    const derived = slugify(item.title);
    // Titre sans slug possible (emoji, CJK, cyrillique) : repli sur `notion-<8 premiers hexadécimaux de la page>`, imposé au CLI.
    const page = notionPageId(item.url);
    const base = derived ?? (page === null ? null : `notion-${page.slice(0, 8)}`);
    // Sans aucun slug possible, le CLI refuse (code 2) : aucun suffixe à essayer.
    const attempts: (string | undefined)[] = [derived !== null ? undefined : base ?? undefined];
    if (base !== null) for (let n = 2; n <= MAX_SLUG_SUFFIX; n++) attempts.push(`${base.slice(0, 64 - `-${n}`.length).replace(/-+$/, '')}-${n}`);
    let last = '';
    for (const id of attempts) {
      // `code` tu dans la réponse, comme avant : la to-do ne le lit pas.
      const outcome = gatedOutcome(await this.gate.launch(this.options.launch, {
        command: 'subject-new', title: item.title, journeyId, notion: item.url, jiraKey: item.jiraKey,
        ...(id !== undefined && { id }), registryFile: this.options.registryFile,
      }, this.options.index), { code: false });
      if (outcome.ok) return { status: 201, body: { subjectId: outcome.id } };
      // Porte pleine (aucun refus du CLI) ou refus autre que « id déjà pris » : rendu tel quel.
      if (outcome.refusal?.code !== 'taken') return { status: outcome.reply.status, body: outcome.reply.body };
      last = outcome.refusal.error;
    }
    return { status: 409, body: { error: last || 'sujet de même id déjà existant' } };
  }
}
