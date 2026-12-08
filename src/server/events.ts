// Bus SSE de /api/events (R28, ADR-0002) : un flux par onglet qui porte l'index (run, removed, rescan) et les étapes
// des runs EN_COURS suivis (steps, end), lues par offset d'octets dans transcript.jsonl et projetées par steps.ts.
//
// Aucun tampon de rejeu : l'id SSE vaut `<epoch>-<seq>` et ne sert qu'à dire au client s'il doit tout recharger
// (resync) ; les offsets d'étapes voyagent dans le corps des `steps` et la reprise passe par /api/runs/:id/steps.
// Pas de blocage en tête de file : chaque client a sa file (octets en attente, âge de la plus vieille écriture),
// la diffusion n'attend jamais une écriture, et un minuteur ferme le client trop lent.
// Un id n'est jamais transformé en chemin : le lecteur d'un run part de `entry.folder`, venu de l'index.

import { closeSync, fstatSync, openSync, readSync } from 'node:fs';
import { isFinal } from '../runs/status.ts';
import { runPath } from '../runs/store.ts';
import type { IndexClock, IndexError, IndexedRun, RunIndex } from './index.ts';
import { projectLine } from './steps.ts';
import type { Step } from './steps.ts';
import { readNewLines } from './tail.ts';
import type { TailResult } from './tail.ts';
import type { StepsMessage } from '../contract/runs.ts';
import { runSummary } from './view.ts';
import type { RunSummary } from './view.ts';

export const MAX_CLIENTS = 16;
export const MAX_WATCH = 8;
export const MAX_STEPS_PER_MESSAGE = 500;
export const READ_WINDOW_BYTES = 256 * 1024;
export const MAX_PENDING_BYTES = 1024 * 1024;
export const MAX_PENDING_AGE_MS = 30_000;
export const PING_MS = 15_000;
export const SWEEP_MS = 5_000;
export const HELLO_RETRY_MS = 2_000;

/** Ce que le hub utilise d'un flux SSE Hono (`SSEStreamingApi`) ; un faux le remplace dans les tests. */
export interface EventSink {
  writeSSE(message: { event?: string; data: string; id?: string; retry?: number }): Promise<void>;
  write(text: string): Promise<unknown>;
  abort(): void;
  close(): Promise<void>;
  /** Coupe la connexion sous-jacente (client lent qui ne lit plus) ; facultatif. */
  destroy?(): void;
}

/**
 * Horloge du hub : la part de l'horloge de l'index qu'il utilise (le hub n'a pas de `setTimeout` ; ses seuls minuteurs
 * sont le balayage et les pings). Une même fausse horloge peut servir aux deux dans les tests (issue #32).
 */
export type HubClock = Pick<IndexClock, 'now' | 'setInterval' | 'clearInterval'>;

const realClock: HubClock = {
  now: () => Date.now(),
  setInterval: (callback, ms) => {
    const handle = setInterval(callback, ms);
    handle.unref();
    return handle;
  },
  clearInterval: (handle) => clearInterval(handle as NodeJS.Timeout),
};

export type HubIndex = Pick<RunIndex, 'get' | 'on' | 'off' | 'epoch'>;

export interface EventHubOptions {
  index: HubIndex;
  /**
   * Vrai si l'empreinte du registre courant a changé depuis le sondage précédent (ADR-0013) ; premier appel au
   * start(), qui mémorise seulement.
   */
  registryChanged?: () => boolean;
  /**
   * Vrai si l'empreinte de la persona servie a changé (persona.ts, personaProbe) : le balayage diffuse alors `persona`,
   * pas `rescan`, pour que le client relise /api/persona sans recharger ses listes. Premier appel au start().
   */
  personaChanged?: () => boolean;
  /**
   * Vrai si `state/autonomie.json` a changé depuis le sondage précédent (autonomyFileProbe) : le balayage diffuse alors
   * `autonomy`, pour que la pastille et le bandeau se relisent même quand l'écrivain est `agenticos autonomie` lancé en
   * CLI. Premier appel au start().
   */
  autonomyChanged?: () => boolean;
  /** Vrai si `state/fournisseurs.json` a changé depuis le sondage précédent (providersFileProbe) : le balayage diffuse `providers`. */
  providersChanged?: () => boolean;
  clock?: HubClock;
  /** Lecture incrémentale ; injectable pour simuler une erreur passagère. */
  read?: (file: string, offset: number, maxBytes: number) => TailResult;
  summarize?: (entry: IndexedRun) => RunSummary;
}

/** Corps de l'événement SSE `steps` : contrat (ADR-0060). */
export type { StepsMessage };

interface PendingWrite {
  at: number;
  bytes: number;
}

export interface HubClient {
  readonly key: number;
  readonly watching: ReadonlySet<string>;
  /** Résolue quand le client est fermé (déconnexion, client lent, arrêt du hub). */
  readonly done: Promise<void>;
}

interface Client extends HubClient {
  sink: EventSink;
  watching: Set<string>;
  pending: Map<number, PendingWrite>;
  pendingBytes: number;
  ping: unknown;
  closed: boolean;
  resolve: () => void;
}

interface Reader {
  id: string;
  /** Offset de lecture : juste après la dernière ligne complète lue. */
  offset: number;
  /** Fin du dernier `steps` émis : `from` du suivant (les lignes sans étape ne produisent pas de message). */
  sentTo: number;
  refs: number;
  cwd: string | null;
  immediate: NodeJS.Immediate | null;
  /** Faux tant que la fin courante du fichier n'a pas pu être lue (erreur autre que ENOENT à l'abonnement). */
  positioned: boolean;
}

export interface HubStats {
  clients: number;
  readers: number;
  slowDisconnects: number;
}

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

/**
 * Position juste après le dernier `\n` du fichier (0 s'il n'y en a pas) : un lecteur créé pendant l'écriture d'une
 * ligne ne démarre pas au milieu ; elle lui sera rendue entière une fois terminée. Descripteur fermé avant de rendre.
 */
function endOfLastLine(file: string): number {
  const fd = openSync(file, 'r');
  try {
    const end = fstatSync(fd).size;
    const chunk = Buffer.alloc(64 * 1024);
    let position = end;
    while (position > 0) {
      const start = Math.max(0, position - chunk.length);
      const length = position - start;
      let filled = 0;
      while (filled < length) {
        const read = readSync(fd, chunk, filled, length - filled, start + filled);
        if (read === 0) break;
        filled += read;
      }
      const index = chunk.subarray(0, filled).lastIndexOf(0x0a);
      if (index !== -1) return start + index + 1;
      position = start;
    }
    return 0;
  } finally {
    closeSync(fd);
  }
}

/** Lecture de l'en-tête `Last-Event-ID` : même époque → pas de resync. */
export function needsResync(lastEventId: string | undefined | null, epoch: number): boolean {
  if (!lastEventId) return true;
  const match = /^(\d{1,16})-(\d{1,16})$/.exec(lastEventId.trim());
  return match === null || Number(match[1]) !== epoch;
}

export class EventHub {
  readonly epoch: number;

  private readonly index: HubIndex;
  private readonly clock: HubClock;
  private readonly read: (file: string, offset: number, maxBytes: number) => TailResult;
  private readonly summarize: (entry: IndexedRun) => RunSummary;
  private readonly registryChanged: (() => boolean) | undefined;
  private readonly personaChanged: (() => boolean) | undefined;
  private readonly autonomyChanged: (() => boolean) | undefined;
  private readonly providersChanged: (() => boolean) | undefined;
  private readonly clients = new Set<Client>();
  private readonly readers = new Map<string, Reader>();
  private readonly errorMap = new Map<string, { message: string; at: string }>();
  private seq = 0;
  private writeSeq = 0;
  private clientSeq = 0;
  private slowDisconnects = 0;
  private sweepTimer: unknown = null;
  private stopped = false;

  private readonly onCreated = (id: string) => this.onRun(id);
  private readonly onUpdated = (id: string) => this.onRun(id);
  private readonly onRemoved = (id: string) => this.onRemove(id);
  private readonly onRescan = () => this.broadcast('rescan', {});
  private readonly onTranscript = (id: string) => this.pump(id);

  constructor(options: EventHubOptions) {
    this.index = options.index;
    this.epoch = options.index.epoch;
    this.clock = options.clock ?? realClock;
    this.read = options.read ?? readNewLines;
    this.summarize = options.summarize ?? runSummary;
    this.registryChanged = options.registryChanged;
    this.personaChanged = options.personaChanged;
    this.autonomyChanged = options.autonomyChanged;
    this.providersChanged = options.providersChanged;
  }

  start(): void {
    this.stopped = false;
    this.index.on('created', this.onCreated);
    this.index.on('updated', this.onUpdated);
    this.index.on('removed', this.onRemoved);
    this.index.on('rescan', this.onRescan);
    this.index.on('transcript', this.onTranscript);
    // Premier sondage du registre : un changement survenu après le démarrage sera vu au prochain balayage.
    this.poll();
    this.pollPersona();
    this.pollAutonomy();
    this.pollProviders();
    this.sweepTimer = this.clock.setInterval(() => this.sweep(), SWEEP_MS);
  }

  /** Ferme tous les clients, vide les lecteurs, coupe les minuteurs et retire les écouteurs de l'index. */
  stop(): void {
    this.stopped = true;
    this.index.off('created', this.onCreated);
    this.index.off('updated', this.onUpdated);
    this.index.off('removed', this.onRemoved);
    this.index.off('rescan', this.onRescan);
    this.index.off('transcript', this.onTranscript);
    if (this.sweepTimer !== null) this.clock.clearInterval(this.sweepTimer);
    this.sweepTimer = null;
    for (const client of [...this.clients]) this.closeClient(client, false);
    for (const reader of this.readers.values()) if (reader.immediate) clearImmediate(reader.immediate);
    this.readers.clear();
  }

  stats(): HubStats {
    return { clients: this.clients.size, readers: this.readers.size, slowDisconnects: this.slowDisconnects };
  }

  errors(): IndexError[] {
    return [...this.errorMap.entries()].map(([id, error]) => ({ id, ...error }));
  }

  /** Activité résiduelle, pour vérifier qu'un `stop()` ne laisse rien. */
  activity(): { sweep: boolean; pings: number; immediates: number } {
    return {
      sweep: this.sweepTimer !== null,
      pings: [...this.clients].filter((client) => client.ping !== null).length,
      immediates: [...this.readers.values()].filter((reader) => reader.immediate !== null).length,
    };
  }

  hasRoom(): boolean {
    return !this.stopped && this.clients.size < MAX_CLIENTS;
  }

  /** Signal venu d'ailleurs que l'index (liste des tâches planifiées changée) : les listes se rechargent. */
  notifyRescan(): void {
    if (!this.stopped) this.broadcast('rescan', {});
  }

  /** Accord d'un fournisseur donné par le serveur : les clients relisent `GET /api/actions`. */
  notifyProviders(): void {
    if (!this.stopped) this.broadcast('providers', {});
  }

  /** Réglage d'autonomie fait par le serveur (pause, niveau, accord) : les clients relisent `GET /api/autonomy`. */
  notifyAutonomy(): void {
    if (!this.stopped) this.broadcast('autonomy', {});
  }

  /**
   * Nouveau client : `watch` doit déjà avoir passé le pré-filtre des ids ; chaque id est encore résolu par l'index
   * ici (inconnu ou en trop → ignoré, aucune lecture disque). Envoie `hello`, puis `end` pour un run suivi déjà final.
   */
  connect(sink: EventSink, options: { watch?: readonly string[]; lastEventId?: string | null } = {}): HubClient {
    let resolve!: () => void;
    const done = new Promise<void>((settle) => (resolve = settle));
    const client: Client = {
      key: ++this.clientSeq,
      sink,
      watching: new Set(),
      pending: new Map(),
      pendingBytes: 0,
      ping: null,
      closed: false,
      done,
      resolve,
    };
    if (this.stopped) {
      client.closed = true;
      resolve();
      return client;
    }
    const finals: string[] = [];
    for (const id of options.watch ?? []) {
      if (client.watching.size >= MAX_WATCH) break;
      if (client.watching.has(id)) continue;
      const entry = this.index.get(id);
      if (!entry) continue;
      client.watching.add(entry.folder);
      if (isFinal(entry.meta.status)) finals.push(entry.folder);
    }
    this.clients.add(client);
    this.send(client, 'hello', {
      epoch: this.epoch,
      serverTime: new Date(this.clock.now()).toISOString(),
      resync: needsResync(options.lastEventId, this.epoch),
      watching: [...client.watching],
    }, HELLO_RETRY_MS);
    for (const id of finals) {
      client.watching.delete(id);
      this.send(client, 'end', { id });
    }
    for (const id of client.watching) this.acquire(id);
    if (!client.closed) client.ping = this.clock.setInterval(() => this.ping(client), PING_MS);
    return client;
  }

  /** Déconnexion du client (onAbort) ; sans effet sur un client déjà fermé. */
  disconnect(handle: HubClient): void {
    const client = [...this.clients].find((candidate) => candidate.key === handle.key);
    if (client) this.closeClient(client, false);
  }

  // --- diffusion ---

  private nextId(): string {
    this.seq += 1;
    return `${this.epoch}-${this.seq}`;
  }

  private broadcast(event: string, payload: unknown): void {
    for (const client of [...this.clients]) this.send(client, event, payload);
  }

  /** Écriture sans attente : la file du client est tenue à jour à la résolution de la promesse. */
  private send(client: Client, event: string, payload: unknown, retry?: number): void {
    if (client.closed) return;
    const data = JSON.stringify(payload);
    const id = this.nextId();
    const bytes = Buffer.byteLength(data, 'utf8') + event.length + id.length + 24;
    this.enqueue(client, bytes, () => client.sink.writeSSE(retry === undefined ? { event, data, id } : { event, data, id, retry }));
  }

  private ping(client: Client): void {
    this.enqueue(client, 8, () => client.sink.write(': ping\n\n'));
  }

  private enqueue(client: Client, bytes: number, write: () => Promise<unknown>): void {
    if (client.closed) return;
    const key = ++this.writeSeq;
    client.pending.set(key, { at: this.clock.now(), bytes });
    client.pendingBytes += bytes;
    const settle = () => {
      const write = client.pending.get(key);
      if (!write) return;
      client.pending.delete(key);
      client.pendingBytes -= write.bytes;
    };
    let promise: Promise<unknown>;
    try {
      promise = write();
    } catch {
      settle();
      this.closeClient(client, false);
      return;
    }
    // Pas de contrôle de taille ici : une rafale synchrone (fin de run, arriéré) dépasse 1 Mo avant que le client
    // sain ait pu lire ; seul le balayage de 5 s juge la file.
    promise.then(settle, settle);
  }

  private closeClient(client: Client, slow: boolean): void {
    if (client.closed) return;
    client.closed = true;
    this.clients.delete(client);
    if (client.ping !== null) this.clock.clearInterval(client.ping);
    client.ping = null;
    for (const id of client.watching) this.release(id);
    client.watching.clear();
    client.pending.clear();
    client.pendingBytes = 0;
    if (slow) this.slowDisconnects += 1;
    try {
      client.sink.abort();
      void client.sink.close().catch(() => {});
      if (slow) client.sink.destroy?.();
    } catch {
      // Flux déjà fermé.
    }
    client.resolve();
  }

  /** Minuteur de 5 s : clients lents, registre, persona d'iZy, lecteurs en erreur passagère. */
  private sweep(): void {
    const now = this.clock.now();
    for (const client of [...this.clients]) {
      const oldest = client.pending.values().next().value as PendingWrite | undefined;
      if (client.pendingBytes > MAX_PENDING_BYTES || (oldest !== undefined && now - oldest.at > MAX_PENDING_AGE_MS)) {
        this.closeClient(client, true);
      }
    }
    if (this.poll()) this.broadcast('rescan', {});
    if (this.pollPersona()) this.broadcast('persona', {});
    if (this.pollAutonomy()) this.broadcast('autonomy', {});
    if (this.pollProviders()) this.broadcast('providers', {});
    for (const reader of [...this.readers.values()]) {
      if (this.errorMap.has(`events:${reader.id}`)) this.pump(reader.id);
    }
  }

  /** Sonde le registre ; vrai s'il a changé. Une exception devient l'erreur events:registry de health. */
  private poll(): boolean {
    if (!this.registryChanged) return false;
    try {
      const changed = this.registryChanged();
      this.clearError('events:registry');
      return changed;
    } catch (error) {
      this.setError('events:registry', messageOf(error));
      return false;
    }
  }

  /** Sonde la persona d'iZy ; vrai si sa version servie a changé. Une exception devient l'erreur events:persona. */
  private pollPersona(): boolean {
    if (!this.personaChanged) return false;
    try {
      const changed = this.personaChanged();
      this.clearError('events:persona');
      return changed;
    } catch (error) {
      this.setError('events:persona', messageOf(error));
      return false;
    }
  }

  /** Sonde `fournisseurs.json` ; vrai s'il a changé. Une exception devient l'erreur events:providers. */
  private pollProviders(): boolean {
    if (!this.providersChanged) return false;
    try {
      const changed = this.providersChanged();
      this.clearError('events:providers');
      return changed;
    } catch (error) {
      this.setError('events:providers', messageOf(error));
      return false;
    }
  }

  /** Sonde `autonomie.json` ; vrai s'il a changé. Une exception devient l'erreur events:autonomy. */
  private pollAutonomy(): boolean {
    if (!this.autonomyChanged) return false;
    try {
      const changed = this.autonomyChanged();
      this.clearError('events:autonomy');
      return changed;
    } catch (error) {
      this.setError('events:autonomy', messageOf(error));
      return false;
    }
  }

  // --- index ---

  private onRun(id: string): void {
    const entry = this.index.get(id);
    if (!entry) return;
    this.broadcast('run', this.summarize(entry));
    if (isFinal(entry.meta.status) && this.readers.has(id)) this.finish(id);
  }

  private onRemove(id: string): void {
    this.broadcast('removed', { id });
    this.dropReader(id);
    for (const client of this.clients) client.watching.delete(id);
  }

  // --- lecteurs ---

  private acquire(id: string): void {
    const existing = this.readers.get(id);
    if (existing) {
      existing.refs += 1;
      return;
    }
    const entry = this.index.get(id);
    if (!entry) return;
    const file = runPath(entry.folder, 'transcript.jsonl');
    let offset = 0;
    let positioned = true;
    try {
      // L'historique passe par /api/runs/:id/steps ; le flux part de la fin courante du fichier.
      offset = endOfLastLine(file);
    } catch (error) {
      // Transcript pas encore créé : lecture depuis 0 quand il apparaîtra. Autre erreur : offset à positionner,
      // nouvelle tentative au prochain pump/sweep (jamais un départ à 0 qui rejouerait tout l'historique).
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
        positioned = false;
        this.setError(`events:${id}`, messageOf(error));
      }
    }
    const cwd = typeof entry.meta.action.cwd === 'string' ? entry.meta.action.cwd : null;
    this.readers.set(id, { id, offset, sentTo: offset, refs: 1, cwd, immediate: null, positioned });
  }

  /** Positionne un lecteur resté « à positionner » ; rend faux si l'erreur persiste. */
  private position(reader: Reader): boolean {
    if (reader.positioned) return true;
    const entry = this.index.get(reader.id);
    if (!entry) return false;
    try {
      reader.offset = endOfLastLine(runPath(entry.folder, 'transcript.jsonl'));
      reader.sentTo = reader.offset;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
        this.setError(`events:${reader.id}`, messageOf(error));
        return false;
      }
    }
    reader.positioned = true;
    this.clearError(`events:${reader.id}`);
    return true;
  }

  private release(id: string): void {
    const reader = this.readers.get(id);
    if (!reader) return;
    reader.refs -= 1;
    if (reader.refs <= 0) this.dropReader(id);
  }

  private dropReader(id: string): void {
    const reader = this.readers.get(id);
    if (!reader) return;
    if (reader.immediate) clearImmediate(reader.immediate);
    this.readers.delete(id);
    this.clearError(`events:${id}`);
  }

  /** Une fenêtre de lecture ; si `more`, la suivante part au prochain tour de boucle. */
  private pump(id: string): void {
    const reader = this.readers.get(id);
    if (!reader || this.stopped) return;
    const more = this.readOnce(reader);
    if (more && reader.immediate === null) {
      reader.immediate = setImmediate(() => {
        reader.immediate = null;
        if (this.readers.get(id) === reader) this.pump(id);
      });
    }
  }

  /** Run passé final : lecture jusqu'à la fin (toutes fenêtres), dernier `steps`, puis `end`, puis libération. */
  private finish(id: string): void {
    const reader = this.readers.get(id);
    if (!reader) return;
    if (reader.immediate) clearImmediate(reader.immediate);
    reader.immediate = null;
    for (let guard = 0; guard < 100_000 && this.readOnce(reader); guard += 1);
    for (const client of [...this.clients]) {
      if (!client.watching.has(id)) continue;
      this.send(client, 'end', { id });
      client.watching.delete(id);
    }
    this.dropReader(id);
  }

  /** Lit une fenêtre, émet ses étapes aux abonnés ; rend vrai s'il reste des lignes complètes. */
  private readOnce(reader: Reader): boolean {
    const entry = this.index.get(reader.id);
    if (!entry) return false;
    if (!this.position(reader)) return false;
    const result = this.read(runPath(entry.folder, 'transcript.jsonl'), reader.offset, READ_WINDOW_BYTES);
    if (result.error) {
      // Absent : rien à lire encore. Erreur passagère : offset inchangé, nouvelle tentative au prochain signal.
      if (!result.missing) this.setError(`events:${reader.id}`, `lecture du transcript : ${result.error}`);
      return false;
    }
    this.clearError(`events:${reader.id}`);
    if (result.reset) reader.sentTo = 0;
    let reset = result.reset;
    let chunk: Step[] = [];
    let chunkFrom = reader.sentTo;
    const flush = (to: number) => {
      if (chunk.length === 0 && !reset) return;
      this.emitSteps({ id: reader.id, from: chunkFrom, to, steps: chunk, reset });
      reset = false;
      chunk = [];
      chunkFrom = to;
      reader.sentTo = to;
    };
    const lines = result.lines;
    for (let n = 0; n < lines.length; n += 1) {
      const { steps } = projectLine(lines[n].text, lines[n].o, { cwd: reader.cwd });
      if (steps.length === 0) continue;
      // Découpe aux frontières de ligne : les étapes d'une ligne ne sont jamais réparties sur deux messages.
      if (chunk.length > 0 && chunk.length + steps.length > MAX_STEPS_PER_MESSAGE) flush(lines[n].o);
      chunk.push(...steps);
    }
    reader.offset = result.offset;
    flush(result.offset);
    return result.more;
  }

  private emitSteps(message: StepsMessage): void {
    for (const client of [...this.clients]) {
      if (client.watching.has(message.id)) this.send(client, 'steps', message);
    }
  }

  // --- erreurs ---

  private setError(id: string, message: string): void {
    this.errorMap.delete(id);
    this.errorMap.set(id, { message, at: new Date(this.clock.now()).toISOString() });
  }

  private clearError(id: string): void {
    this.errorMap.delete(id);
  }
}
