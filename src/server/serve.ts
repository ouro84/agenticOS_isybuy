// Démarrage du serveur local : index des runs, journal hérité, Hono sur 127.0.0.1 seulement (ADR-0002, ADR-0007).

import { existsSync, lstatSync, readdirSync, statSync } from 'node:fs';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { serve } from '@hono/node-server';
import { fingerprintProbe, LiveRegistry } from '../registry/live.ts';
import { loadRegistry } from '../registry/load.ts';
import { configConsoleLines, configHealthErrors, currentConfig } from '../config.ts';
import type { LoadedConfig } from '../config.ts';
import { DEFAULT_PORT } from '../paths.ts';
import { AGENTICOS_ROOT, isAlive } from '../runs/store.ts';
import { disabledReason, notifyRunEnd } from '../runs/toast.ts';
import { createApp, JournalCache } from './app.ts';
import { CONNECTORS_ACTION_ID, connectorHealthErrors } from './connectors.ts';
import type { JournalSource } from './app.ts';
import { EventHub } from './events.ts';
import type { HubClock } from './events.ts';
import { RunIndex } from './index.ts';
import { launchByCli } from './launcher.ts';
import { LoginProbe } from './login.ts';
import type { Launcher } from './launcher.ts';
import { openWithDefaultApp, revealInExplorer } from './open.ts';
import type { FileOpener } from './open.ts';
import { MarksStore } from './marks.ts';
import { defaultPersonaFile, LivePersona, personaProbe } from './persona.ts';
import { foldersFromEnv, ScheduleReader } from './schedule.ts';
import type { TaskRead } from './schedule.ts';
import { SearchIndex } from './search.ts';
import { SubjectIndex } from './subjects.ts';
import { LaunchGate } from './launch-gate.ts';
import { TodoService } from './todo.ts';

export { DEFAULT_PORT };
/** Invariant réseau : jamais d'écoute hors de la boucle locale, et ce n'est pas un paramètre. */
const HOSTNAME = '127.0.0.1';

/** Erreur de démarrage avec le code de sortie du CLI : 1 port pris, 2 dashboard absent. */
export class ServeError extends Error {
  readonly exitCode: number;

  constructor(message: string, exitCode: number) {
    super(message);
    this.exitCode = exitCode;
  }
}

/** dist/ d'AgenticOS, déduit de l'emplacement du code ; `AGENTICOS_DIST_DIR` le remplace (tests). */
export function defaultDistDir(): string {
  const override = process.env.AGENTICOS_DIST_DIR;
  return override ? path.resolve(override) : path.join(AGENTICOS_ROOT, 'dist');
}

export interface ServeOptions {
  /** Port ; `port` de la configuration sinon (ADR-0026), 4680 sans configuration. */
  port?: number;
  distDir?: string;
  /** Registre ; `registry` de la configuration sinon, `<racine>/actions.yaml` sans configuration. */
  registryFile?: string;
  /** persona.yaml d'iZy ; `defaultPersonaFile()` sinon (`AGENTICOS_PERSONA_FILE`, configuration, racine d'AgenticOS). */
  personaFile?: string;
  /** Sources du dashboard, pour l'avertissement de build périmé. */
  webDir?: string;
  /** false : index sans watcher, le tick de 2 s suffit (tests du repli). */
  watch?: boolean;
  /** Lanceur de POST /api/runs ; `launchByCli` sur le CLI d'AgenticOS par défaut (tests : nodePath, cliPath injectés). */
  launch?: Launcher;
  /** Ouvreur du fichier source d'une question ; `openWithDefaultApp` (Open-File.ps1) par défaut, simulé dans les tests. */
  openFile?: FileOpener;
  /** Afficheur du fichier produit dans l'explorateur ; `revealInExplorer` (Show-InExplorer.ps1) par défaut, simulé dans les tests. */
  revealFile?: FileOpener;
  /** Horloge du hub (tests : FakeClock pour le balayage de 5 s). */
  clock?: HubClock;
  /**
   * Dossiers du Planificateur lus pour R24 (ADR-0018) ; par défaut `AGENTICOS_TASK_FOLDERS` (séparés par `;`), sinon
   * `taskFolders` de la configuration, sinon `\AgenticOS\`. Liste vide : aucune lecture.
   */
  taskFolders?: string[];
  /** Configuration chargée (tests) ; `currentConfig()` sinon, lue une fois pour la vie du serveur (ADR-0026). */
  config?: LoadedConfig;
  /** Lecture des tâches injectée (tests, bac à sable) ; PowerShell sinon. */
  readTasks?: TaskRead;
  /** Sonde du login claude.ai (#34, D6) ; null : aucune. Par défaut `loginProbeDisabled` décide. */
  login?: LoginProbe | null;
  /** Signal d'un run clos orphelin sous les yeux de l'index (#34, D7) ; `notifyRunEnd` (toast Windows) par défaut. */
  notifyOrphan?: (id: string) => void;
}

/**
 * Pourquoi la sonde du login ne doit pas tourner, ou null. `AGENTICOS_NO_LOGIN_PROBE=1` la coupe toujours ; un dossier de
 * runs de test (`AGENTICOS_RUNS_DIR`) ou un process `node --test` (`NODE_TEST_CONTEXT`, même règle que src/config.ts)
 * sans faux claude (`AGENTICOS_CLAUDE`) aussi : un test n'interroge jamais le vrai login du poste. Avec le faux claude,
 * la sonde tourne contre lui.
 */
export function loginProbeDisabled(env: NodeJS.ProcessEnv = process.env): string | null {
  if (env.AGENTICOS_NO_LOGIN_PROBE === '1') return 'AGENTICOS_NO_LOGIN_PROBE=1';
  if (env.AGENTICOS_RUNS_DIR && !env.AGENTICOS_CLAUDE) return 'AGENTICOS_RUNS_DIR défini sans faux claude';
  if (env.NODE_TEST_CONTEXT && !env.AGENTICOS_CLAUDE) return 'NODE_TEST_CONTEXT sans faux claude';
  return null;
}

export interface ServerHandle {
  server: Server;
  index: RunIndex;
  marks: MarksStore;
  search: SearchIndex;
  /** Bus SSE de /api/events, créé une fois le port ouvert. */
  events: EventHub;
  /** Persona d'iZy relue à la demande (GET /api/persona : `persona.payload()`). */
  persona: LivePersona;
  port: number;
  close(): Promise<void>;
}

/** Date de modification la plus récente sous un dossier, sans suivre les liens ; 0 si absent. */
function newestMtime(target: string): number {
  let stats;
  try {
    stats = lstatSync(target);
  } catch {
    return 0;
  }
  if (!stats.isDirectory()) return stats.isFile() ? stats.mtimeMs : 0;
  let newest = 0;
  for (const name of readdirSync(target)) newest = Math.max(newest, newestMtime(path.join(target, name)));
  return newest;
}

/** Vrai si une source du dashboard est plus récente que dist/index.html (AC-8). */
export function isDashboardStale(distDir: string, webDir: string): boolean {
  if (!existsSync(webDir)) return false;
  try {
    const built = statSync(path.join(distDir, 'index.html')).mtimeMs;
    const sources = Math.max(
      newestMtime(path.join(webDir, 'index.html')),
      newestMtime(path.join(webDir, 'vite.config.ts')),
      newestMtime(path.join(webDir, 'src')),
    );
    return sources > built;
  } catch {
    return false;
  }
}

export async function startServer(options: ServeOptions = {}): Promise<ServerHandle> {
  const config = options.config ?? currentConfig();
  const port = options.port ?? config.values.port;
  const distDir = options.distDir ?? defaultDistDir();
  // Absolu : le CLI relit ce fichier depuis AGENTICOS_ROOT, pas depuis le cwd du serveur.
  const registryFile = path.resolve(options.registryFile ?? config.values.registry);
  const webDir = options.webDir ?? path.join(AGENTICOS_ROOT, 'web');

  if (!existsSync(path.join(distDir, 'index.html'))) throw new ServeError('dashboard non construit : npm run build', 2);
  if (isDashboardStale(distDir, webDir)) console.error('dashboard plus ancien que web/src : npm run build');

  // Le journal hérité est lu une fois au démarrage (ADR-0013) ; le registre, lui, est relu à la demande.
  const startup = loadRegistry(registryFile);
  const declared = startup.legacyJournals[0];
  const live = new LiveRegistry(registryFile, { legacyBaseline: declared ?? null });
  const persona = new LivePersona(options.personaFile ?? (process.env.AGENTICOS_PERSONA_FILE ? defaultPersonaFile() : config.values.personaFile));
  const journal: JournalSource | undefined = declared
    ? { config: declared, dir: path.dirname(declared.file) }
    : undefined;

  if (startup.legacyJournals.length > 1) {
    console.error(`registre : ${startup.legacyJournals.length} legacy_journal déclarés, seul le premier est lu (${declared!.file})`);
  }

  // L'index ne démarre qu'une fois le port obtenu : un second serveur ne balaie ni n'écrit rien.
  // Run clos orphelin vu par l'index : toast Windows (#34, D7), par le même chemin que le worker (ADR-0017). Toast coupé
  // (tests, AGENTICOS_NO_TOAST) : rien du tout, pas même la ligne « toast ignoré » qu'écrirait notifyRunEnd dans le transcript.
  const notifyOrphan = options.notifyOrphan ?? ((id: string) => {
    if (disabledReason(process.env, process.platform) === null) notifyRunEnd(id);
  });
  const index = new RunIndex({ watch: options.watch ?? true, onOrphan: notifyOrphan });
  const login = options.login !== undefined ? options.login : loginProbeDisabled() === null ? new LoginProbe() : null;
  const marks = new MarksStore({ index });
  const search = new SearchIndex();

  // Cache partagé entre les routes et le hub (stat de 5 s du journal hérité → rescan).
  const journalCache = journal ? new JournalCache(journal) : undefined;
  let hub: EventHub | null = null;
  // Tâches planifiées (R24) : une liste lue qui change se signale comme un rescan, les écrans relisent /api/actions.
  const schedule = new ScheduleReader({
    folders: options.taskFolders ?? foldersFromEnv(process.env, config.values.taskFolders),
    ...(options.readTasks && { read: options.readTasks }),
    onChange: () => hub?.notifyRescan(),
  });

  // To-do Notion (#37, ADR-0030) : même lanceur et même registre que les routes ; la lecture du démarrage part plus bas.
  const subjectIndex = new SubjectIndex();
  const launcher: Launcher = options.launch ?? ((request) => launchByCli(request));
  const gate = new LaunchGate();
  const todo = new TodoService({
    registry: () => live.current(), index, subjects: subjectIndex, launch: launcher, registryFile, schedule, gate,
  });

  let actualPort = port;
  const app = createApp({
    index, marks, search, journal, journalCache, registry: () => live.current(),
    // Sujets (ADR-0029) : dossier relu à chaque requête (AGENTICOS_SUBJECTS_DIR ou `subjectsDir`), lecture seule.
    subjects: subjectIndex, todo, gate, jiraBrowseUrl: config.values.jiraBrowseUrl, distDir, getPort: () => actualPort, events: () => hub,
    // Le CLI relit ce même fichier : la requête ne choisit jamais le registre.
    registryFile, launch: launcher, openFile: options.openFile ?? openWithDefaultApp, revealFile: options.revealFile ?? revealInExplorer, persona, schedule,
    config: { healthErrors: () => configHealthErrors(config) },
    ...(login && { login }),
    // Branchée seulement si le registre courant déclare l'action : sans elle, « sonde jamais passée » serait un faux problème.
    connectors: {
      actionId: CONNECTORS_ACTION_ID, healthErrors: connectorHealthErrors,
      enabled: () => live.current().registry.actions.some((action) => action.id === CONNECTORS_ACTION_ID),
    },
  });
  // requireHostHeader false : la garde répond elle-même 403 à une requête sans Host (Node répondrait 400).
  const server = serve({
    fetch: app.fetch, port, hostname: HOSTNAME, serverOptions: { requireHostHeader: false },
  }) as Server;
  try {
    await new Promise<void>((resolve, reject) => {
      const onListening = () => {
        server.off('error', onError);
        resolve();
      };
      const onError = (error: Error) => {
        server.off('listening', onListening);
        reject(error);
      };
      server.once('listening', onListening);
      server.once('error', onError);
    });
  } catch (error) {
    index.stop();
    search.stop();
    schedule.stop();
    todo.stop();
    login?.stop();
    server.close();
    if ((error as NodeJS.ErrnoException).code === 'EADDRINUSE') {
      throw new ServeError(`port ${port} déjà utilisé : un serveur iZy OS tourne peut-être déjà`, 1);
    }
    throw error;
  }
  actualPort = (server.address() as AddressInfo).port;
  // Première sonde du login dès le démarrage : /api/health a un résultat sans attendre 5 minutes.
  void login?.refresh();
  index.start();
  // Après l'index : la recréation de state/server.json consulte les marks.json indexés.
  marks.start();
  index.on('rescan', () => marks.rescan());
  search.start(index);
  const events = new EventHub({
    index, legacyChanged: journalCache ? () => journalCache.poll() : undefined, registryChanged: fingerprintProbe(live),
    personaChanged: personaProbe(persona),
    ...(options.clock && { clock: options.clock }),
  });
  events.start();
  hub = events;
  // Après le premier scan de l'index : « aucun run en cours » et « âge du cache » se lisent sur des runs indexés.
  void todo.startupRefresh();

  console.log(`iZy OS : http://${HOSTNAME}:${actualPort}`);
  console.log(`${index.size} run(s) indexé(s)${journal ? `, journal hérité : ${declared!.file}` : ''}`);
  for (const line of configConsoleLines(config)) console.error(line);
  for (const issue of live.current().errors) console.error(`registre : ${issue.file}:${issue.line} — ${issue.message}`);
  for (const error of persona.healthErrors()) console.error(`persona : ${error.message}`);
  for (const error of index.errors()) console.error(`index : ${error.id} — ${error.message}`);
  for (const error of marks.errors()) console.error(`marques : ${error.id} — ${error.message}`);
  for (const warning of marks.warnings()) console.error(`marques : ${warning}`);

  let closing: Promise<void> | null = null;
  const close = () => {
    closing ??= new Promise<void>((resolve) => {
      // Le hub d'abord : ses flux ouverts empêcheraient server.close() d'aboutir.
      events.stop();
      index.stop();
      search.stop();
      schedule.stop();
      todo.stop();
      login?.stop();
      server.close(() => resolve());
      server.closeAllConnections?.();
    });
    return closing;
  };
  return { server, index, marks, search, events, persona, port: actualPort, close };
}

/** Intervalle de surveillance du process parent (tâche planifiée, voir scripts/Start-Server.ps1). */
export const PARENT_WATCH_MS = 2_000;

/**
 * SIGINT et SIGTERM arrêtent l'index puis le serveur ; rend une promesse résolue à l'arrêt.
 * Si AGENTICOS_PARENT_PID est posé (par Start-Server.ps1), le serveur s'arrête aussi quand ce process disparaît :
 * arrêter la tâche planifiée tue son powershell mais pas ses enfants. Les workers des runs restent détachés (ADR-0002).
 */
export function untilSignal(handle: ServerHandle, env = process.env): Promise<void> {
  return new Promise((resolve) => {
    let watcher: NodeJS.Timeout | undefined;
    const stop = () => {
      process.off('SIGINT', stop);
      process.off('SIGTERM', stop);
      if (watcher) clearInterval(watcher);
      void handle.close().then(resolve);
    };
    process.on('SIGINT', stop);
    process.on('SIGTERM', stop);
    const parentPid = Number(env.AGENTICOS_PARENT_PID);
    // Lu une fois puis retiré : les workers lancés par le serveur (M2) ne doivent pas hériter du PID du parent.
    delete env.AGENTICOS_PARENT_PID;
    if (Number.isInteger(parentPid) && parentPid > 0) {
      watcher = setInterval(() => {
        if (!isAlive(parentPid)) {
          console.error(`process parent ${parentPid} disparu : arrêt du serveur`);
          stop();
        }
      }, PARENT_WATCH_MS);
      watcher.unref();
    }
  });
}
