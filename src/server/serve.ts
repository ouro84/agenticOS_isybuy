// Démarrage du serveur local : index des runs, Hono sur 127.0.0.1 seulement (ADR-0002, ADR-0007).

import { existsSync, lstatSync, mkdirSync, readdirSync, statSync } from 'node:fs';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { serve } from '@hono/node-server';
import { fingerprintProbe, LiveRegistry } from '../registry/live.ts';
import { configConsoleLines, configHealthErrors, currentConfig } from '../config.ts';
import type { LoadedConfig } from '../config.ts';
import { DEFAULT_PORT } from '../paths.ts';
import { IZY_OS_ROOT, isAlive, stateDir } from '../runs/store.ts';
import { changelogAt, fetchedAt, headCommit, readPending, readRepo, rootFingerprint } from '../station/update-git.ts';
import { UPDATE_CHECK_DELAY_MS, UpdateWatcher, updateCheckDisabled, updatePhrase } from './updates.ts';
import { disabledReason, notifyRunEnd } from '../runs/toast.ts';
import { createApp } from './app.ts';
import { cleanupDeposits } from './attachments.ts';
import { CONNECTORS_ACTION_ID, connectorHealthErrors } from './connectors.ts';
import { EventHub } from './events.ts';
import type { HubClock } from './events.ts';
import { RunIndex } from './index.ts';
import { launchByCli } from './launcher.ts';
import { LoginProbe } from './login.ts';
import type { Launcher } from './launcher.ts';
import { openWithDefaultApp, revealInExplorer } from './open.ts';
import type { FileOpener } from './open.ts';
import { MarksStore } from './marks.ts';
import { autonomyFileProbe, providersFileProbe } from './autonomy.ts';
import { defaultPersonaFile, LivePersona, personaProbe } from './persona.ts';
import { foldersFromEnv, ScheduleReader } from './schedule.ts';
import type { TaskRead } from './schedule.ts';
import { SearchIndex } from './search.ts';
import { SubjectIndex } from './subjects.ts';
import { LaunchGate } from './launch-gate.ts';
import { TodoService } from './todo.ts';
import { AgendaService } from './agenda.ts';
import { AttentesService } from './attentes.ts';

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

/** dist/ d'iZy OS, déduit de l'emplacement du code ; `IZY_OS_DIST_DIR` le remplace (tests). */
export function defaultDistDir(): string {
  const override = process.env.IZY_OS_DIST_DIR;
  return override ? path.resolve(override) : path.join(IZY_OS_ROOT, 'dist');
}

export interface ServeOptions {
  /** Port ; `port` de la configuration sinon (ADR-0026), 4680 sans configuration. */
  port?: number;
  distDir?: string;
  /** Registre ; `registry` de la configuration sinon, `<racine>/actions.yaml` sans configuration. */
  registryFile?: string;
  /** persona.yaml d'iZy ; `defaultPersonaFile()` sinon (`IZY_OS_PERSONA_FILE`, configuration, racine d'iZy OS). */
  personaFile?: string;
  /** Sources du dashboard, pour l'avertissement de build périmé. */
  webDir?: string;
  /** false : index sans watcher, le tick de 2 s suffit (tests du repli). */
  watch?: boolean;
  /** Lanceur de POST /api/runs ; `launchByCli` sur le CLI d'iZy OS par défaut (tests : nodePath, cliPath injectés). */
  launch?: Launcher;
  /** Ouvreur du fichier source d'une question ; `openWithDefaultApp` (Open-File.ps1) par défaut, simulé dans les tests. */
  openFile?: FileOpener;
  /** Afficheur du fichier produit dans l'explorateur ; `revealInExplorer` (Show-InExplorer.ps1) par défaut, simulé dans les tests. */
  revealFile?: FileOpener;
  /** Horloge du hub (tests : FakeClock pour le balayage de 5 s). */
  clock?: HubClock;
  /**
   * Dossiers du Planificateur lus pour R24 (ADR-0018) ; par défaut `IZY_OS_TASK_FOLDERS` (séparés par `;`), sinon
   * `taskFolders` de la configuration, sinon `\izy-os\`. Liste vide : aucune lecture.
   */
  taskFolders?: string[];
  /** Commit servi (tests) ; HEAD de la racine lu au démarrage sinon (#50, D507). */
  commit?: string | null;
  /** Configuration chargée (tests) ; `currentConfig()` sinon, lue une fois pour la vie du serveur (ADR-0026). */
  config?: LoadedConfig;
  /** Lecture des tâches injectée (tests, bac à sable) ; PowerShell sinon. */
  readTasks?: TaskRead;
  /** Sonde du login claude.ai (#34, D6) ; null : aucune. Par défaut `loginProbeDisabled` décide. */
  login?: LoginProbe | null;
  /** Signal d'un run clos orphelin sous les yeux de l'index (#34, D7) ; `notifyRunEnd` (toast Windows) par défaut. */
  notifyOrphan?: (id: string) => void;
  /** Avis de mise à jour (#225) ; null : aucun. Par défaut `updateCheckDisabled` et `updateCheckHours` décident. */
  updates?: UpdateWatcher | null;
}

/**
 * Pourquoi la sonde du login ne doit pas tourner, ou null. `IZY_OS_NO_LOGIN_PROBE=1` la coupe toujours ; un dossier de
 * runs de test (`IZY_OS_RUNS_DIR`) ou un process `node --test` (`NODE_TEST_CONTEXT`, même règle que src/config.ts)
 * sans faux claude (`IZY_OS_CLAUDE`) aussi : un test n'interroge jamais le vrai login du poste. Avec le faux claude,
 * la sonde tourne contre lui.
 */
export function loginProbeDisabled(env: NodeJS.ProcessEnv = process.env): string | null {
  if (env.IZY_OS_NO_LOGIN_PROBE === '1') return 'IZY_OS_NO_LOGIN_PROBE=1';
  if (env.IZY_OS_RUNS_DIR && !env.IZY_OS_CLAUDE) return 'IZY_OS_RUNS_DIR défini sans faux claude';
  if (env.NODE_TEST_CONTEXT && !env.IZY_OS_CLAUDE) return 'NODE_TEST_CONTEXT sans faux claude';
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
  // Absolu : le CLI relit ce fichier depuis IZY_OS_ROOT, pas depuis le cwd du serveur.
  const registryFile = path.resolve(options.registryFile ?? config.values.registry);
  const webDir = options.webDir ?? path.join(IZY_OS_ROOT, 'web');

  if (!existsSync(path.join(distDir, 'index.html'))) throw new ServeError('dashboard non construit : npm run build', 2);
  if (isDashboardStale(distDir, webDir)) console.error('dashboard plus ancien que web/src : npm run build');
  // Commit servi (#50, D507) : lu une fois, au démarrage ; un pull ultérieur ne le change pas tant que le serveur tourne.
  const commit = options.commit !== undefined ? options.commit : await headCommit(IZY_OS_ROOT);

  // Le registre est relu à la demande (ADR-0013).
  const live = new LiveRegistry(registryFile);
  const persona = new LivePersona(options.personaFile ?? (process.env.IZY_OS_PERSONA_FILE ? defaultPersonaFile() : config.values.personaFile));

  // L'index ne démarre qu'une fois le port obtenu : un second serveur ne balaie ni n'écrit rien.
  // Run clos orphelin vu par l'index : toast Windows (#34, D7), par le même chemin que le worker (ADR-0017). Toast coupé
  // (tests, IZY_OS_NO_TOAST) : rien du tout, pas même la ligne « toast ignoré » qu'écrirait notifyRunEnd dans le transcript.
  const notifyOrphan = options.notifyOrphan ?? ((id: string) => {
    if (disabledReason(process.env, process.platform) === null) notifyRunEnd(id);
  });
  const index = new RunIndex({ watch: options.watch ?? true, onOrphan: notifyOrphan });
  const login = options.login !== undefined ? options.login : loginProbeDisabled() === null ? new LoginProbe() : null;
  const marks = new MarksStore({ index });
  const search = new SearchIndex();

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
  // Agenda et attentes (#48, ADR-0055) : même lanceur, même porte, même report hors des créneaux que la to-do.
  const agenda = new AgendaService({ registry: () => live.current(), index, launch: launcher, registryFile, schedule, gate });
  const attentes = new AttentesService({ registry: () => live.current(), index, launch: launcher, registryFile, schedule, gate });
  // Avis de mise à jour (#225, ADR-0069) : lecture git en arrière-plan, au démarrage puis toutes les `updateCheckHours`.
  const updates = options.updates !== undefined ? options.updates : updateCheckDisabled(config.values.updateCheckHours) === null
    ? new UpdateWatcher({
      root: IZY_OS_ROOT, commitServi: commit,
      providers: () => (live.current().registry.providers ?? [])
        .filter((provider) => provider.state === 'charge').map((provider) => ({ nom: provider.name, dossier: provider.dir })),
      readRepo, readPending, changelogAt, fetchedAt, now: Date.now,
      intervalMs: config.values.updateCheckHours * 3600_000, delayMs: UPDATE_CHECK_DELAY_MS, phrase: updatePhrase(IZY_OS_ROOT),
    })
    : null;

  let actualPort = port;
  const app = createApp({
    index, marks, search, registry: () => live.current(),
    // Sujets (ADR-0029) : dossier relu à chaque requête (IZY_OS_SUBJECTS_DIR ou `subjectsDir`), lecture seule.
    subjects: subjectIndex, todo, agenda, attentes, gate, jiraBrowseUrl: config.values.jiraBrowseUrl, distDir, getPort: () => actualPort, events: () => hub,
    // Le CLI relit ce même fichier : la requête ne choisit jamais le registre.
    registryFile, launch: launcher, openFile: options.openFile ?? openWithDefaultApp, revealFile: options.revealFile ?? revealInExplorer, persona, schedule,
    scheduleFolder: config.values.scheduleFolder, commit, empreinte: rootFingerprint(IZY_OS_ROOT),
    config: { healthErrors: () => configHealthErrors(config) },
    ...(login && { login }),
    ...(updates && { updates }),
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
    agenda.stop();
    attentes.stop();
    updates?.stop();
    login?.stop();
    server.close();
    if ((error as NodeJS.ErrnoException).code === 'EADDRINUSE') {
      throw new ServeError(`port ${port} déjà utilisé : un serveur iZy OS tourne peut-être déjà`, 1);
    }
    throw error;
  }
  actualPort = (server.address() as AddressInfo).port;
  // Dossier d'état : la sonde du login peut y écrire son journal de débogage (#85, `claudeDebugLog`).
  try {
    mkdirSync(stateDir(), { recursive: true });
    // Dépôts temporaires de pièces jointes restés d'un arrêt brutal (ADR-0044) : plus de 24 h, supprimés.
    cleanupDeposits(path.join(stateDir(), 'depots'));
  } catch (error) {
    console.error(`dossier d'état : création impossible (${(error as NodeJS.ErrnoException).code ?? 'erreur'})`);
  }
  // Première sonde du login dès le démarrage : /api/health a un résultat sans attendre 5 minutes.
  void login?.refresh();
  index.start();
  search.start(index);
  const events = new EventHub({
    index, registryChanged: fingerprintProbe(live),
    personaChanged: personaProbe(persona),
    autonomyChanged: autonomyFileProbe(),
    providersChanged: providersFileProbe(),
    ...(options.clock && { clock: options.clock }),
  });
  events.start();
  hub = events;
  // Après le premier scan de l'index : « aucun run en cours » et « âge du cache » se lisent sur des runs indexés.
  void todo.startupRefresh();
  void agenda.startupRefresh();
  void attentes.startupRefresh();
  updates?.start();

  console.log(`iZy OS : http://${HOSTNAME}:${actualPort}`);
  console.log(`${index.size} run(s) indexé(s)`);
  for (const line of configConsoleLines(config)) console.error(line);
  for (const issue of live.current().errors) console.error(`registre : ${issue.file}:${issue.line} — ${issue.message}`);
  for (const error of persona.healthErrors()) console.error(`persona : ${error.message}`);
  for (const error of index.errors()) console.error(`index : ${error.id} — ${error.message}`);
  for (const error of marks.errors()) console.error(`marques : ${error.id} — ${error.message}`);

  let closing: Promise<void> | null = null;
  const close = () => {
    closing ??= new Promise<void>((resolve) => {
      // Le hub d'abord : ses flux ouverts empêcheraient server.close() d'aboutir.
      events.stop();
      index.stop();
      search.stop();
      schedule.stop();
      todo.stop();
      agenda.stop();
      attentes.stop();
      updates?.stop();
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
 * Si IZY_OS_PARENT_PID est posé (par Start-Server.ps1), le serveur s'arrête aussi quand ce process disparaît :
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
    const parentPid = Number(env.IZY_OS_PARENT_PID);
    // Lu une fois puis retiré : les workers lancés par le serveur (M2) ne doivent pas hériter du PID du parent.
    delete env.IZY_OS_PARENT_PID;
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
