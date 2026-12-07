// Worker détaché : attend sa place dans la file, exécute l'instantané d'action de runs/<id>/meta.json et écrit
// l'état final (ADR-0002, ADR-0009, ADR-0011). Il n'écrit jamais le meta.json d'un autre run, et jamais par-dessus
// un statut final écrit par un lecteur (markOrphan) : le premier final gagne.
// Stop : stop.request est lu avant le pid, à chaque tour d'attente, juste après la prise de place, puis surveillé
// pendant le runner ; le worker tue l'arbre (jamais après `exit`) et écrit lui-même ARRETE.

import { existsSync, mkdirSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { hostname } from 'node:os';
import { setTimeout as sleep } from 'node:timers/promises';
import { currentConfig } from '../config.ts';
import { CLAUDE_DEBUG_FILE, runClaude } from '../runners/claude.ts';
import type { ClaudeRun } from '../runners/claude.ts';
import type { KillResult } from '../runners/kill.ts';
import { collectOutputs } from '../runners/outputs.ts';
import { LaunchError } from '../runners/process.ts';
import type { KilledBy } from '../runners/process.ts';
import { PREPARE_DIR_NAME, runPrepare } from '../runners/prepare.ts';
import { runScript } from '../runners/script.ts';
import type { ScriptResult } from '../runners/script.ts';
import { questionsParamOf, SUBJECT_ID_PATTERN } from '../registry/schema.ts';
import { activeSubjectsBlock, followupSubjectsBlock } from '../subjects/active-context.ts';
import { subjectContextFor } from '../subjects/attachments.ts';
import { declinedPieceIds } from '../server/pieces.ts';
import { readSubject } from '../subjects/store.ts';
import { recordReleves } from '../subjects/followup.ts';
import { readPieces } from '../subjects/pieces.ts';
import type { Action, ClaudeAction, PrepareStep, TriggerRule } from '../registry/schema.ts';
import { continuationCostByModel, differentialCost, referenceCost } from './continue.ts';
import { correctionsContextFor } from './corrections.ts';
import { readJsonFile, runAutoFollowUp } from './auto.ts';
import { DEPOT_COPY, DEPOTS_DIR, readDepot, readPassage } from '../cloud/depot.ts';
import { processRetrieval } from '../cloud/retrieve.ts';
import { readRunCloud } from '../cloud/run-cloud.ts';
import { readEventsBlock, readTriggerTable, registryTriggerTable, runDeclenchements, sameTriggerTable, TABLE_MISMATCH_REASON } from './declenche.ts';
import type { RefusedTable } from './declenche.ts';
import type { TriggerEvent } from './events.ts';
import { isModelId, modelCosts } from './model.ts';
import { LockTimeoutError, withQueueLock } from './lock.ts';
import {
  canStart, judgeUnreadable, maxRuns, queueMaxWaitMs, queuePollMs, scanRecentRuns, stopPollMs, UNREADABLE_TURNS_AS_OCCUPIED,
} from './queue.ts';
import { parsePieces } from './pieces.ts';
import { MAX_RELEVES_WARNINGS, parseReleves } from './releves.ts';
import { parseProposals } from './proposals.ts';
import { extractQuestions, storedQuestions } from './questions.ts';
import { TODO_FILE, extractTodo, todoFileContent } from './todo.ts';
import { AGENDA_FILE, agendaFileContent, extractAgenda } from './agenda.ts';
import { ATTENTES_FILE, attentesFileContent, extractAttentes } from './attentes.ts';
import { filterTreated, parseTreated } from './treated.ts';
import { capReportBody, formatDuration } from './report.ts';
import { maskSecrets } from './secrets.ts';
import { awaitToasts, notifyCapReached, notifyRunEnd } from './toast.ts';
import { isFinal, parseStatusLine } from './status.ts';
import { RESUME_MAX, resumeAfterStatus } from './resume.ts';
import type { ResumeCheck } from './resume.ts';
import type { RunStatus } from './status.ts';
import {
  appendTranscript, finishRun, isAlive, isRunIdShape, normalizeMeta, readMeta, readQuestionsFrom, readStopRequest, runPath, runsDir, STOP_FILE, updateMetaUnlessFinal, writeJsonAtomic,
} from './store.ts';
import type { RunMeta, StopRequest } from './store.ts';
import { stripBom } from '../util/guards.ts';

/** Départs que la sonde d'un run fini doit lancer (ADR-0052) : table de l'instantané (ou son refus) et événements du bloc. */
interface PendingTriggers {
  sourceId: string;
  rules: TriggerRule[] | RefusedTable;
  events: TriggerEvent[];
}

export interface Outcome {
  status: RunStatus;
  cause: string | null;
}

/** Verdicts déclarés par la ligne STATUT : seuls à porter un résumé (ADR-0048). */
const DECLARED: readonly RunStatus[] = ['OK', 'PARTIEL', 'PANNE', 'A_VALIDER', 'A_REPONDRE'];

/**
 * Résumé lu sous la ligne STATUT (ADR-0048), seulement quand le verdict vient de l'agent ou du script : `lines` est le
 * message final (claude, `maxLines` 1) ou la sortie standard (script, 5).
 */
export function readResume(status: RunStatus, lines: readonly string[] | null, maxLines: number): ResumeCheck | null {
  if (!DECLARED.includes(status) || lines === null) return null;
  return resumeAfterStatus(lines, maxLines);
}

/** Champ `resume` à écrire (absent sans phrase gardée) ; un refus ou une coupe laisse une ligne dans le transcript. */
function resumeFields(id: string, check: ResumeCheck | null): { resume?: string } {
  if (check === null) return {};
  if (check.resume === undefined) {
    appendTranscript(id, { stream: 'system', line: `résumé écarté : ${check.refused ?? 'motif inconnu'}` });
    return {};
  }
  if (check.cut) appendTranscript(id, { stream: 'system', line: `résumé coupé à ${RESUME_MAX} caractères` });
  return { resume: check.resume };
}

/** Attente du verrou par le worker : courte, un verrou indisponible ne fait que reporter au tour suivant. */
const WORKER_LOCK_WAIT_MS = 5_000;

/** La surveillance relit le meta.json de son run une fois sur dix (≈ 5 s au pas de 500 ms). */
const CLOSED_CHECK_EVERY = 10;

/**
 * Écriture finale du worker. Relit meta.json : déjà final (clos par un lecteur, règle du délai), le worker n'écrit ni
 * meta.json ni report.md et le note seulement dans le transcript (ADR-0010).
 */
export function finishOwn(
  id: string,
  result: Parameters<typeof finishRun>[1],
  body: string,
  extra?: Parameters<typeof finishRun>[3],
  options?: Parameters<typeof finishRun>[4],
): RunMeta | null {
  const current = readMeta(id);
  if (isFinal(current.status)) {
    appendTranscript(id, {
      stream: 'system',
      line: `run déjà clos (${current.status}${current.cause ? ` — ${current.cause}` : ''}) : issue du worker non écrite`,
    });
    return null;
  }
  return finishRun(id, result, body, extra, options);
}

/**
 * Toute mise à jour intermédiaire du worker (pid, startedAt, queuedAt, childPid, session) passe par ici : statut relu
 * juste avant l'écriture, rien d'écrit sur un run devenu final. Rend false dans ce cas.
 */
function updateOwn(id: string, patch: Partial<RunMeta>): boolean {
  return updateMetaUnlessFinal(id, patch) !== null;
}

/** Le worker décide sur la présence de stop.request ; son contenu n'enrichit que la cause (readStopRequest). */
const stopRequested = (id: string) => existsSync(runPath(id, STOP_FILE));

const unknownRequest = (): StopRequest => ({ requestedAt: new Date().toISOString(), by: 'inconnu' });

const NOT_RESPONDING = 'le process ne répondait plus';

/** Cause d'un run arrêté : « arrêté à la demande (<by>) », complétée si le process n'a pas répondu au kill. */
export function stopCause(request: StopRequest, unresponsive = false): string {
  return `arrêté à la demande (${request.by})${unresponsive ? ` ; ${NOT_RESPONDING}` : ''}`;
}

const REQUESTERS: Record<StopRequest['by'], string> = {
  dashboard: 'le dashboard',
  terminal: 'le terminal (agenticos stop)',
  inconnu: 'un auteur inconnu',
};

function requestedLabel(request: StopRequest): string {
  const date = new Date(request.requestedAt);
  const local = Number.isNaN(date.getTime()) ? request.requestedAt : date.toLocaleString('fr-FR');
  return `Arrêt demandé par ${REQUESTERS[request.by]} le ${local} (${request.requestedAt}).`;
}

/**
 * CR d'un run arrêté : qui a demandé l'arrêt et quand, le dernier message de l'agent ou la sortie du script s'ils
 * existent, le coût s'il est connu, et l'avertissement que le travail a pu être fait en partie.
 */
export function stoppedReport(
  request: StopRequest,
  details: { runner: boolean; unresponsive?: boolean; lastMessage?: string | null; costUsd?: number | null; output?: string[]; errors?: string[] },
): string {
  const parts = [requestedLabel(request)];
  if (!details.runner) {
    parts.push('Le runner n’a pas été lancé : aucun travail n’a été fait.');
    return parts.join('\n\n');
  }
  parts.push('Le process et ses enfants ont été arrêtés. Le travail a pu être fait en partie : voir le transcript.');
  if (details.unresponsive) {
    parts.push('Le process ne répondait plus 10 s après le kill : des process de son arbre ont pu survivre.');
  }
  if (details.costUsd !== null && details.costUsd !== undefined) parts.push(`Coût connu au moment de l’arrêt : ${details.costUsd} $.`);
  if (details.lastMessage) parts.push(`## Dernier message de l’agent\n\n${details.lastMessage}`);
  if (details.output && details.output.length > 0) parts.push(`## Sortie avant l’arrêt\n\n${details.output.join('\n')}`);
  if (details.errors && details.errors.length > 0) parts.push('## Erreurs\n\n```\n' + details.errors.join('\n') + '\n```');
  return parts.join('\n\n');
}

/**
 * ARRETE sans runner : en file, ou entre la prise de place et le spawn. `childPid` reste null, `durationMs` aussi
 * (même si `startedAt` marque la place prise), et le CR dit que le runner n'a pas été lancé.
 */
function finishStoppedBeforeRunner(id: string, where: string): void {
  const request = readStopRequest(id) ?? unknownRequest();
  const cause = stopCause(request);
  if (!isFinal(readMeta(id).status)) appendTranscript(id, { stream: 'system', line: `ARRETE : ${cause}, ${where}` });
  finishOwn(id, { status: 'ARRETE', cause }, stoppedReport(request, { runner: false }), {}, { runnerLaunched: false });
}

type SlotOutcome = 'started' | 'closed' | 'expired' | 'stopped';

/**
 * Boucle d'attente d'une place (ADR-0011). Chaque tour : relit son meta (final → sortie sans écrire), lit
 * stop.request (→ ARRETE sans runner), expire au-delà de l'attente maximale comptée depuis `createdAt`, puis, sous le
 * verrou, balaie runs/ et prend sa place si son rang dans la file est sous le nombre de places libres. Une lecture en
 * échec dans runs/ (busy) ne donne jamais de place.
 */
async function waitForSlot(id: string): Promise<SlotOutcome> {
  let queuedWritten = false;
  // Tours consécutifs où le meta.json d'un autre run est resté illisible, et ceux déjà signalés au transcript.
  const unreadableStreaks = new Map<string, number>();
  const reportedOccupied = new Set<string>();
  for (;;) {
    const own = readMeta(id);
    if (isFinal(own.status)) return 'closed';
    if (stopRequested(id)) {
      finishStoppedBeforeRunner(id, 'en file, le runner n’a pas été lancé');
      return 'stopped';
    }
    const maxWait = queueMaxWaitMs();
    if (Date.now() - Date.parse(own.createdAt) > maxWait) {
      const cause = `attente en file au-delà de ${formatDuration(maxWait)}`;
      appendTranscript(id, { stream: 'system', line: `TIMEOUT : ${cause}` });
      finishOwn(id, { status: 'TIMEOUT', cause }, `Run expiré : ${cause}. Le runner n'a pas été lancé.`);
      return 'expired';
    }
    let decision: 'start' | 'wait' | 'closed' = 'wait';
    try {
      decision = await withQueueLock(() => {
        const self = normalizeMeta(readMeta(id));
        if (!self || isFinal(self.status)) return 'closed';
        const now = Date.now();
        const { metas, busyRuns } = scanRecentRuns(now);
        const busy = busyRuns.filter((run) => run.id !== id);
        const { pending, occupied } = judgeUnreadable(unreadableStreaks, busy.map((run) => run.id));
        for (const other of occupied) {
          if (reportedOccupied.has(other)) continue;
          reportedOccupied.add(other);
          const code = busy.find((run) => run.id === other)?.code ?? 'inconnu';
          appendTranscript(id, {
            stream: 'system',
            line: `meta.json de ${other} illisible depuis ${UNREADABLE_TURNS_AS_OCCUPIED} tours (${code}) : compté comme place occupée`,
          });
        }
        // Illisible depuis peu : on attend qu'il redevienne lisible avant de juger.
        if (pending.length > 0) return 'wait';
        const max = maxRuns() - occupied.length;
        if (canStart(self, metas, { now, isAlive, host: hostname(), queueMaxWaitMs: maxWait, max })) {
          return updateOwn(id, { startedAt: new Date().toISOString() }) ? 'start' : 'closed';
        }
        if (!queuedWritten) {
          if (!updateOwn(id, { queuedAt: new Date().toISOString() })) return 'closed';
          queuedWritten = true;
        }
        return 'wait';
      }, { waitMs: WORKER_LOCK_WAIT_MS });
    } catch (error) {
      // Verrou indisponible : tour suivant, jamais un échec du run.
      if (!(error instanceof LockTimeoutError)) throw error;
    }
    if (decision === 'start') return 'started';
    if (decision === 'closed') return 'closed';
    await sleep(queuePollMs());
  }
}

interface StopWatch {
  signal: AbortSignal;
  /** Cause de l'abandon : `stop` (stop.request), `clos` (meta.json final écrit par un autre écrivain), ou null. */
  reason(): 'stop' | 'clos' | null;
  dispose(): void;
}

/**
 * Surveillance pendant le runner : stop.request toutes les AGENTICOS_STOP_POLL_MS (défaut 500 ms), meta.json une fois
 * sur dix. Premier contrôle synchrone : un Stop arrivé avant le spawn abandonne le signal, le runner ne démarre pas.
 */
function watchStop(id: string): StopWatch {
  const controller = new AbortController();
  let reason: 'stop' | 'clos' | null = null;
  let ticks = 0;
  const check = () => {
    if (controller.signal.aborted) return;
    if (stopRequested(id)) {
      reason = 'stop';
      const request = readStopRequest(id) ?? unknownRequest();
      appendTranscript(id, { stream: 'system', line: `Stop : demande de ${request.by} (${request.requestedAt}), arrêt de l’arbre du runner` });
      controller.abort();
      return;
    }
    if (++ticks % CLOSED_CHECK_EVERY !== 0) return;
    let current: RunMeta;
    try {
      current = readMeta(id);
    } catch {
      // Lecture passagère impossible (renommage atomique, OneDrive) : tour suivant.
      return;
    }
    if (isFinal(current.status)) {
      reason = 'clos';
      appendTranscript(id, {
        stream: 'system',
        line: `run clos par un autre écrivain (${current.status}${current.cause ? ` — ${current.cause}` : ''}) : arrêt de l’arbre du runner`,
      });
      controller.abort();
    }
  };
  check();
  const timer = setInterval(check, stopPollMs());
  return { signal: controller.signal, reason: () => reason, dispose: () => clearInterval(timer) };
}

/** Résultat du kill dans le transcript : un échec de taskkill ou un process déjà sorti y sont consignés. */
function logKill(id: string) {
  return (result: KillResult, by: KilledBy) => {
    const who = by === 'timeout' ? 'timeout' : 'arrêt';
    const line = result.ok
      ? `kill de l’arbre (${who}) : ${result.gone ? result.error : 'fait'}`
      : `kill de l’arbre (${who}) en échec : ${result.error}`;
    appendTranscript(id, { stream: 'system', line });
  };
}

/**
 * Worker complet : exécute le run (runWorkerCore), puis notifie par un toast Windows s'il vient de finir hors `OK`
 * (R25, ADR-0017). Un run déjà final au démarrage du worker n'est pas notifié : ce n'est pas lui qui l'a terminé.
 */
export async function runWorker(id: string): Promise<void> {
  let wasFinal = true;
  try {
    wasFinal = isFinal(readMeta(id).status);
  } catch {
    // meta.json illisible : le cœur du worker échouera de lui-même, aucun toast.
  }
  // Plafond atteint (ADR-0050) : le run de déclencheur dont le rang égale le plafond le dit dès son démarrage. Ne lève jamais.
  if (!wasFinal) notifyCapReached(id);
  let pending: PendingTriggers | undefined;
  try {
    pending = await runWorkerCore(id);
  } finally {
    if (!wasFinal) {
      // Échelle d'autonomie (ADR-0047) : geste automatique avant le toast, qui le dit. Ne lève jamais ; rien d'écrit
      // pour une action qui n'est pas au niveau automatique.
      await runAutoFollowUp(id);
      notifyRunEnd(id);
      // Sonde d'événements (ADR-0052) : départs un par un, après le statut final ; la trace va dans meta.json. Ne lève jamais.
      if (pending !== undefined) await runDeclenchements(id, pending.sourceId, pending.rules, pending.events);
      // Le toast meurt avec le worker (cli.ts sort aussitôt) : on attend sa fin, plafonnée.
      await awaitToasts();
    }
  }
}

async function runWorkerCore(id: string): Promise<PendingTriggers | undefined> {
  // Run déjà final (marqué « worker jamais démarré » par un lecteur trop tôt) : sortir sans rien écrire (ADR-0010).
  if (isFinal(readMeta(id).status)) return;
  // Stop lu avant tout, avant même le pid.
  if (stopRequested(id)) {
    finishStoppedBeforeRunner(id, 'avant le démarrage du worker');
    return;
  }
  // Le worker est le seul écrivain de meta.json : il y écrit lui-même son pid, puis son début quand il a sa place.
  if (!updateOwn(id, { pid: process.pid })) return;
  const fail = (cause: string) => {
    appendTranscript(id, { stream: 'system', line: `ECHEC : ${cause}` });
    finishOwn(id, { status: 'ECHEC', cause }, `Run en échec : ${cause}.`);
  };
  // Run rapatrié du cloud (ADR-0056) : aucun agent, aucune place en file ; le compte rendu déposé est le message final.
  const raw = readMeta(id) as unknown as Record<string, unknown>;
  if (Object.hasOwn(raw, 'cloud')) {
    try {
      return await importCloud(id, raw, fail);
    } catch (error) {
      if (readMeta(id).status === 'EN_COURS') fail(`erreur inattendue du worker : ${(error as Error).stack ?? error}`);
      return;
    }
  }

  let watch: StopWatch | null = null;
  try {
    if ((await waitForSlot(id)) !== 'started') return;
    // Stop arrivé pendant la prise de place : ARRETE sans runner, avant même le contrôle du cwd.
    if (stopRequested(id)) {
      finishStoppedBeforeRunner(id, 'avant le lancement du runner');
      return;
    }
    const meta = readMeta(id);
    const { action } = meta;
    const startedAt = meta.startedAt!;
    const outputs = (target: Action) => ({ outputs: collectOutputs(target, startedAt) });

    if (!existsSync(action.cwd) || !statSync(action.cwd).isDirectory()) {
      fail(`dossier de travail introuvable : ${action.cwd}`);
      return;
    }

    watch = watchStop(id);
    const common = {
      onSpawn: (pid: number) => updateOwn(id, { childPid: pid }),
      env: { AGENTICOS_RUN_ID: id },
      signal: watch.signal,
      onKill: logKill(id),
    };

    switch (action.runner) {
      case 'script': {
        // AGENTICOS_NODE : le node qui fait tourner AgenticOS, pour un script de l'OS qui rappelle le CLI (prune-runs,
        // ADR-0028) ; une tâche planifiée n'a pas le PATH d'une session interactive.
        const result = await runScript(action, {
          ...common, env: { ...common.env, AGENTICOS_NODE: process.execPath }, onLine: (event) => appendTranscript(id, event),
        });
        watch.dispose();
        if (!result.launched) {
          // Abandon avant le spawn (Stop entre la prise de place et le lancement) : aucun runner n'a tourné.
          finishStoppedBeforeRunner(id, 'avant le lancement du runner');
          return;
        }
        const stop = readStopRequest(id);
        const outcome = scriptOutcome(result, action.timeoutMs, stop);
        const resume = resumeFields(id, readResume(outcome.status, result.timedOut || result.stopped ? null : result.stdout, 5));
        finishOwn(id, { ...outcome, exitCode: result.exitCode }, scriptReport(result, action.timeoutMs, stop), { ...outputs(action), ...resume });
        return;
      }
      case 'claude': {
        // Étape de préparation (ADR-0019) : avant claude, jamais rejouée par une suite (buildContinuation la retire).
        let preparedDir: string | undefined;
        if (action.prepare !== undefined) {
          // Une suite ne prépare jamais (buildContinuation retire l'étape) : un `prepare` dans l'instantané d'une suite
          // vient d'un meta.json modifié. Refus net, sans lancer ni le script ni claude.
          if (meta.parentRunId) throw new LaunchError('préparation refusée : une suite ne rejoue jamais l’étape de préparation');
          const prepared = await prepareStep(id, action as ClaudeAction & { prepare: PrepareStep }, common);
          if (prepared === null) return;
          preparedDir = prepared;
        }
        // Contexte du sujet (ADR-0044) : seulement si l'action le déclare (instantané posé depuis le registre) et que le run
        // est rattaché à un sujet (`meta.subjectId`, explicite ou hérité, jamais déduit). Recalculé à chaque run, même chemin
        // que le dossier préparé ; sujet introuvable, illisible ou sans pièce choisie : le run part sans contexte. Les pièces
        // (`meta.subjectPieces`, ADR-0045) sont une donnée modifiable : forme et existence revérifiées par subjectContextFor.
        const subjectContext = action.subjectContext === true && typeof meta.subjectId === 'string' && SUBJECT_ID_PATTERN.test(meta.subjectId)
          ? subjectContextFor(meta.subjectId, readPieces(meta.subjectPieces))
          : null;
        // Sujets actifs (ADR-0053) : seulement si l'instantané (posé depuis le registre) le déclare. Le sujet du run
        // (`meta.subjectId`, explicite ou hérité) restreint la liste à lui seul. Recalculé à chaque run, rien n'est écrit.
        // Valeur `suivis` (ADR-0057) : le même bloc, suivi des suivis ouverts de chaque sujet.
        const activeSubject = typeof meta.subjectId === 'string' && SUBJECT_ID_PATTERN.test(meta.subjectId) ? meta.subjectId : null;
        const activeText = action.activeSubjectsContext === true
          ? (action.followupSubjectsContext === true ? followupSubjectsBlock(activeSubject) : activeSubjectsBlock(activeSubject))
          : null;
        // Corrections réinjectées (ADR-0046) : fichier écrit par `agenticos run`, chemin déduit de l'id du run ; seulement
        // pour un run sans parent dont l'instantané déclare la clé. Seuls le chemin et deux nombres vont dans la consigne.
        const corrections = action.corrections !== undefined && !meta.parentRunId
          ? correctionsContextFor(id, currentConfig().values.operatorName)
          : null;
        // Rapatriement cloud (ADR-0056) : `out_dir` = dossier du run, déduit de son id ; page de dépôt de la configuration.
        let depots: { outDir: string; page: string } | null = null;
        if (action.provides === 'depots') {
          const page = currentConfig().values.cloudDropPage;
          if (page === null) {
            fail('cloudDropPage absente de la configuration : rapatriement cloud coupé');
            return;
          }
          mkdirSync(runPath(id, DEPOTS_DIR), { recursive: true });
          depots = { outDir: runPath(id), page };
        }
        let spawnedAt: number | null = null;
        let bootWritten = false;
        const run = await runClaude(action, {
          ...common,
          onSpawn: (pid: number) => {
            spawnedAt ??= performance.now();
            common.onSpawn(pid);
          },
          onEvent: (event) => appendTranscript(id, event),
          // Démarrage de claude (ADR-0058) : durée du lancement au premier `system/init`, écrite une fois.
          // Modèle de la session (ADR-0042) : écrit dès l'init, donc visible pendant le run ; hors forme, rien.
          onSession: (sessionId, model) => {
            const bootMs = spawnedAt !== null && !bootWritten ? Math.round(performance.now() - spawnedAt) : undefined;
            bootWritten = true;
            updateOwn(id, { sessionId, ...(bootMs !== undefined && { bootMs }), ...(isModelId(model) && { model }) });
          },
          // Skill nommé : le runner y écrit le préambule, les outils proposables et la consigne commune (prompt système ajouté).
          systemPromptFile: runPath(id, 'system-prompt.md'),
          ...(preparedDir !== undefined && { preparedDir }),
          ...(subjectContext !== null && { subjectContext }),
          ...(activeText !== null && { activeSubjects: { block: activeText } }),
          ...(corrections !== null && { corrections }),
          ...(depots !== null && { depots }),
          // Journal de débogage (#85) : sur demande de la configuration, dans le dossier du run (jamais lu du meta.json).
          ...(currentConfig().values.claudeDebugLog && { debugFile: runPath(id, CLAUDE_DEBUG_FILE) }),
        });
        watch.dispose();
        if (!run.launched) {
          finishStoppedBeforeRunner(id, 'avant le lancement du runner');
          return;
        }
        return await finishClaude(id, meta, action, run, readStopRequest(id));
      }
      case 'cloud-trigger':
        fail('une action cloud-trigger se lit, elle ne se lance pas');
        return;
    }
  } catch (error) {
    const message = error instanceof LaunchError ? error.message : `erreur inattendue du worker : ${(error as Error).stack ?? error}`;
    // Ne jamais laisser le run en EN_COURS si l'état final peut encore s'écrire.
    try {
      if (readMeta(id).status === 'EN_COURS') fail(message);
    } catch {
      // Écriture impossible : le prochain lecteur le marquera orphelin.
    }
  } finally {
    watch?.dispose();
  }
}

/**
 * Run rapatrié (ADR-0056) : la copie du dépôt (ou du passage) écrite dans le run par `agenticos run --depot | --passage`,
 * chemin déduit de l'id, est revalidée ; un dépôt passe par la même fin qu'un run claude (`finishClaude`), sans coût ni
 * session ; un passage sans dépôt finit en PANNE « dépôt absent », avec le message final du journal du passage.
 */
async function importCloud(id: string, raw: Record<string, unknown>, fail: (cause: string) => void): Promise<PendingTriggers | undefined> {
  const cloud = readRunCloud(raw.cloud);
  if (cloud === null) {
    fail('champ cloud du meta.json hors forme : rien à rapatrier');
    return undefined;
  }
  if (stopRequested(id)) {
    finishStoppedBeforeRunner(id, 'avant la lecture du dépôt');
    return undefined;
  }
  const startedAt = new Date().toISOString();
  if (!updateOwn(id, { startedAt })) return undefined;
  const meta = { ...readMeta(id), startedAt };
  const { action } = meta;
  if (action.runner !== 'claude') {
    fail('un run rapatrié est un run claude');
    return undefined;
  }
  const read = readJsonFile(runPath(id, DEPOT_COPY));
  if (!read.ok) {
    fail(read.missing ? 'copie du dépôt absente du run' : `copie du dépôt illisible (${read.error})`);
    return undefined;
  }
  if (cloud.passage !== undefined) {
    const passage = readPassage(read.value, meta.actionId, cloud.passage);
    if (typeof passage === 'string') {
      fail(passage);
      return undefined;
    }
    if (passage.motif !== undefined) {
      appendTranscript(id, { stream: 'system', line: `dépôt ${cloud.passage} écarté, relevé par le rapatriement ${cloud.rapatrieDe}` });
      finishOwn(id, { status: 'PANNE', cause: 'dépôt écarté' },
        `La routine a déposé un compte rendu le ${passage.creeLe}, mais iZy OS l'a écarté : ${passage.motif}.

Le document reste dans la page de dépôt jusqu'au ménage de la routine (30 jours).`);
      return undefined;
    }
    appendTranscript(id, { stream: 'system', line: `passage ${cloud.passage} sans dépôt, relevé par le rapatriement ${cloud.rapatrieDe}` });
    const said = passage.message.trim() === '' ? '(aucun message)' : capReportBody(passage.message);
    finishOwn(id, { status: 'PANNE', cause: 'dépôt absent' },
      `La routine a tourné le ${passage.creeLe} sans déposer de compte rendu dans la page.

## Le passage

${said}`);
    return undefined;
  }
  const depot = readDepot(read.value, meta.actionId);
  if (typeof depot === 'string') {
    fail(depot);
    return undefined;
  }
  appendTranscript(id, { stream: 'system', line: `dépôt ${cloud.depot} rapatrié par ${cloud.rapatrieDe} : tourné dans le cloud de ${depot.debut} à ${depot.depose}` });
  const run: ClaudeRun = {
    exitCode: null, timedOut: false, stopped: false, unresponsive: false, launched: true,
    result: { type: 'result', result: depot.cr }, lastMessage: null, stderrTail: [],
  };
  return finishClaude(id, meta, action, run, null);
}

/**
 * Fin d'un run claude, local ou rapatrié du cloud (ADR-0056) : verdict, coût, propositions, questions, caches de rôle,
 * résumé, pièces, état final, puis les départs de la sonde d'événements s'il y a lieu. Un run rapatrié passe un `run`
 * composé du compte rendu déposé, sans coût ni session.
 */
async function finishClaude(id: string, meta: RunMeta, action: ClaudeAction, run: ClaudeRun, stop: StopRequest | null): Promise<PendingTriggers | undefined> {
  const startedAt = meta.startedAt!;
  const outputs = (target: Action) => ({ outputs: collectOutputs(target, startedAt) });
  const outcome = claudeOutcome(run, action.timeoutMs, stop);
  const reported = run.result?.total_cost_usd ?? null;
  const cost = meta.parentRunId ? differentialCost(reported, parentReferenceCost(meta.parentRunId)) : { costUsd: reported, note: null };
  if (cost.note) appendTranscript(id, { stream: 'system', line: cost.note });
  const reportedByModel = modelCosts(run.result?.modelUsage);
  const costByModel = meta.parentRunId ? continuationCostByModel(reportedByModel, parentMetaForCost(meta.parentRunId)) : reportedByModel;
  // A_VALIDER lu : le bloc `propositions` est analysé sur le message final complet, avant plafonnement du CR. Une
  // erreur d'analyse ne change pas le verdict (il appartient à l'agent, ADR-0005). Autre verdict : champs à null.
  const parsed = outcome.status === 'A_VALIDER' ? parseProposals(run.result?.result ?? '') : { proposals: null, error: null };
  // Questions (#29) : lues pour tout verdict. Aucune question trouvée n'est pas une erreur : `questionsError` ne dit
  // que « bloc présent mais inexploitable ».
  const found = extractQuestions(run.result?.result ?? '');
  for (const warning of found.warnings ?? []) appendTranscript(id, { stream: 'system', line: `questions : ${warning}` });
  if (action.provides === 'todo') writeTodoCache(id, run.result?.result ?? '');
  if (action.provides === 'agenda' || action.provides === 'attentes') writeFeedCache(id, action.provides, run.result?.result ?? '');
  const finalText = typeof run.result?.result === 'string' ? run.result.result : null;
  const resume = resumeFields(id, readResume(outcome.status, finalText === null ? null : finalText.split(/\r?\n/), 1));
  // Rapatriement cloud (ADR-0056) : dépôts relus et lancés un par un, dépôts écartés et passages sans dépôt, cloud.json,
  // avant l'issue (le serveur relit cloud.json dès le run fini). Un lancement refusé fait finir en PARTIEL, avec la liste :
  // un compte rendu cloud perdu ne doit pas passer pour une vérification silencieuse.
  let retrievalProblems: string[] = [];
  if ((outcome.status === 'OK' || outcome.status === 'PARTIEL') && action.provides === 'depots' && !meta.parentRunId && !stopRequested(id)) {
    retrievalProblems = processRetrieval(id, finalText ?? '', (line) => appendTranscript(id, { stream: 'system', line }));
  }
  const retrievalOutcome = retrievalProblems.length > 0 && outcome.status === 'OK'
    ? { ...outcome, status: 'PARTIEL' as const, cause: retrievalProblems.length > 1 ? `${retrievalProblems.length} rapatriements en échec` : 'un rapatriement en échec' }
    : outcome;
  const retrievalSection = retrievalProblems.length === 0 ? '' : `\n\n## Rapatriements en échec\n\n${retrievalProblems.map((line) => `- ${line}`).join('\n')}\n`;
  const releves = await relevesFields(id, meta, action, run.result?.result ?? '', outcome.status);
  const finished = finishOwn(id, { ...retrievalOutcome, exitCode: run.exitCode }, `${claudeReport(run, action.timeoutMs, stop)}${retrievalSection}`, {
    ...treatedFields(id, meta, run.result?.result ?? ''),
    ...outputs(action),
    proposals: parsed.proposals,
    proposalsError: parsed.error,
    questions: storedQuestions(found.questions),
    questionsError: found.absent ? null : found.error,
    ...piecesFields(id, meta, action, run.result?.result ?? '', outcome.status),
    ...releves,
    costUsd: cost.costUsd,
    reportedCostUsd: reported,
    costByModel,
    reportedCostByModel: reportedByModel,
    ...(run.result?.session_id && { sessionId: run.result.session_id }),
    permissionDenials: run.result?.permission_denials ?? null,
    ...resume,
  });

  // Sonde d'événements (ADR-0052) : seulement pour une action dont l'instantané déclare `declenche` (posé depuis le
  // registre au lancement), run sans parent, issue OK ou PARTIEL écrite par ce worker. Un bloc absent n'écrit rien.
  if (finished !== null && (outcome.status === 'OK' || outcome.status === 'PARTIEL') && !meta.parentRunId && action.declenche !== undefined) {
    const rules = readTriggerTable(action.declenche, meta.actionId);
    if (rules === null) {
      appendTranscript(id, { stream: 'system', line: 'evenements : table declenche de l’instantané illisible, aucun événement lancé' });
      return undefined;
    }
    const parsed = readEventsBlock(id, finalText ?? '');
    if (parsed.events.length === 0) return undefined;
    // L'instantané est une donnée modifiable : la table doit être celle de l'action courante du registre, sinon rien ne part.
    const current = registryTriggerTable(meta.actionId);
    if (current === null || !sameTriggerTable(rules, current)) {
      appendTranscript(id, { stream: 'system', line: `evenements : ${TABLE_MISMATCH_REASON}, aucun événement lancé` });
      return { sourceId: meta.actionId, rules: { refused: TABLE_MISMATCH_REASON }, events: parsed.events };
    }
    return { sourceId: meta.actionId, rules, events: parsed.events };
  }
  return undefined;
}

/**
 * Relevés d'un suivi post-livraison (ADR-0057) : pour une action qui fournit `releves`, avec ou sans parent, verdicts OK,
 * PARTIEL et A_REPONDRE seulement (ni ECHEC, TIMEOUT, ARRETE ni PANNE), le bloc `releves` du message final est analysé et
 * chaque entrée rangée dans `suivi.json` par `recordReleves` (seul écrivain, sous verrou). Portée : le sujet du run
 * (`meta.subjectId`) sinon les sujets actifs. Les avertissements vont au transcript (`releves : …`) et, au nombre de 20,
 * dans `meta.releves`. Une autre action : {} (meta.json identique). Ne lève jamais, ne touche jamais au verdict.
 */
async function relevesFields(id: string, meta: RunMeta, action: Action, message: string, status: RunStatus): Promise<Pick<RunMeta, 'releves'>> {
  if (action.runner !== 'claude' || action.provides !== 'releves') return {};
  if (status !== 'OK' && status !== 'PARTIEL' && status !== 'A_REPONDRE') return {};
  const note = (line: string) => {
    try {
      appendTranscript(id, { stream: 'system', line });
    } catch {
      // Transcript indisponible : rien de plus à faire.
    }
  };
  try {
    const parsed = parseReleves(message);
    const warnings: string[] = [...parsed.warnings];
    if (parsed.error !== null) warnings.push(parsed.error);
    let recorded = { recorded: 0, discarded: 0, bilans: 0, suivis: [] as { sujet: string; version: string; semaines: number; ouvert: boolean; bilan: boolean; attente: boolean }[], warnings: [] as string[] };
    if (parsed.entries.length > 0) {
      const scope = typeof meta.subjectId === 'string' && SUBJECT_ID_PATTERN.test(meta.subjectId) ? meta.subjectId : null;
      recorded = await recordReleves(parsed.entries, { runId: id, scope });
      warnings.push(...recorded.warnings);
    }
    for (const warning of warnings) note(`releves : ${warning}`);
    return { releves: { enregistres: recorded.recorded, ecartes: recorded.discarded, avertissements: warnings.slice(0, MAX_RELEVES_WARNINGS), bilans: recorded.bilans, suivis: recorded.suivis } };
  } catch (error) {
    note(`releves : rangement impossible (${(error as Error).message})`);
    return { releves: { enregistres: 0, ecartes: 0, avertissements: ['Rangement des relevés impossible.'], bilans: 0, suivis: [] } };
  }
}

/**
 * Pièces proposées (ADR-0053, D301) : pour une action qui fournit `pieces`, tout verdict sauf ECHEC, TIMEOUT et ARRETE, le
 * bloc `pieces` du message final est analysé ; une pièce dont le sujet n'existe pas, n'est pas lisible ou dont l'URL est déjà
 * dans ses `documents` est écartée avec un avertissement au transcript (`pieces : …`). Portée (revue de sécurité) : avec un
 * sujet de run (`meta.subjectId`, valide) seul ce sujet, sinon les seuls sujets `actif` (ceux du bloc injecté). Un lien que
 * les `pieces.json` des runs précédents de la même action ont écarté (lecture seule, 90 jours, 200 runs) ne revient pas (D302).
 * Le reste va dans `meta.json` (`pieces`, `piecesError`). Une autre action : {} (meta.json identique). Ne lève jamais, ne
 * touche jamais au verdict.
 */
function piecesFields(id: string, meta: RunMeta, action: Action, message: string, status: RunStatus): Pick<RunMeta, 'pieces' | 'piecesError'> {
  if (action.runner !== 'claude' || action.provides !== 'pieces') return {};
  if (status === 'ECHEC' || status === 'TIMEOUT' || status === 'ARRETE') return {};
  const note = (line: string) => {
    try {
      appendTranscript(id, { stream: 'system', line });
    } catch {
      // Transcript indisponible : rien de plus à faire.
    }
  };
  try {
    const parsed = parsePieces(message);
    for (const warning of parsed.warnings) note(`pieces : ${warning}`);
    if (parsed.absent) return { pieces: [], piecesError: null };
    if (parsed.error !== null) return { pieces: [], piecesError: parsed.error };
    const runSubject = typeof meta.subjectId === 'string' && SUBJECT_ID_PATTERN.test(meta.subjectId) ? meta.subjectId : null;
    let declined: Set<string> | null = null;
    const kept = parsed.pieces.filter((piece) => {
      const read = readSubject(piece.subject);
      if (read === null) { note(`pieces : pièce « ${piece.title} » écartée : sujet ${piece.subject} introuvable.`); return false; }
      if (!read.ok) { note(`pieces : pièce « ${piece.title} » écartée : sujet ${piece.subject} illisible.`); return false; }
      if (runSubject !== null && piece.subject !== runSubject) { note(`pieces : pièce « ${piece.title} » écartée : sujet ${piece.subject} différent du sujet du run.`); return false; }
      if (runSubject === null && read.subject.status !== 'actif') { note(`pieces : pièce « ${piece.title} » écartée : sujet ${piece.subject} non actif.`); return false; }
      if (read.subject.documents.some((doc) => doc.url === piece.url)) { note(`pieces : pièce « ${piece.title} » écartée : URL déjà jointe au sujet ${piece.subject}.`); return false; }
      declined ??= previouslyDeclined(id, action.id);
      if (declined.has(piece.id)) { note(`pieces : pièce « ${piece.title} » écartée : lien déjà écarté lors d'un passage précédent.`); return false; }
      return true;
    });
    return { pieces: kept, piecesError: null };
  } catch (error) {
    note(`pieces : bloc non lu (${(error as Error).message})`);
    return { pieces: [], piecesError: 'bloc pieces non lu' };
  }
}

/** Ids de pièces écartées par Arnaud dans les runs précédents de l'action : lecture seule, vide si `runs/` est illisible. */
function previouslyDeclined(selfId: string, actionId: string): Set<string> {
  try {
    return declinedPieceIds(actionId, selfId, readdirSync(runsDir()), readMeta);
  } catch {
    return new Set();
  }
}

/**
 * Ids envoyés d'une cible (ADR-0031) : le `questionsFrom` du run pour la cible, celui de sa racine pour une suite, relu
 * dans le meta.json de la racine et revalidé (donnée synchronisée, donc modifiable). Illisible ou absent : aucun id.
 */
function sentIdsOf(meta: RunMeta): string[] {
  if (!meta.parentRunId) return readQuestionsFrom(meta.questionsFrom)?.ids ?? [];
  const rootId = meta.rootRunId;
  if (typeof rootId !== 'string' || !isRunIdShape(rootId)) return [];
  try {
    const root = normalizeMeta(JSON.parse(readFileSync(runPath(rootId, 'meta.json'), 'utf8').replace(/^﻿/, '')));
    return readQuestionsFrom(root?.questionsFrom)?.ids ?? [];
  } catch {
    return [];
  }
}

/**
 * Bloc `traitees` du message final (ADR-0031), pour un run dont l'instantané déclare un paramètre `questions` seulement :
 * `treatedQuestions` (filtré aux ids envoyés, null sans bloc exploitable) et `treatedQuestionsError`. Une ligne `system`
 * au transcript par avertissement et par id ignoré. Ne lève jamais, ne touche jamais au verdict. Tout autre run : {}.
 */
function treatedFields(id: string, meta: RunMeta, message: string): Pick<RunMeta, 'treatedQuestions' | 'treatedQuestionsError'> {
  if (!Array.isArray(meta.action.params) || questionsParamOf(meta.action) === null) return {};
  const note = (line: string) => {
    try {
      appendTranscript(id, { stream: 'system', line });
    } catch {
      // Transcript indisponible : rien de plus à faire.
    }
  };
  try {
    const parsed = parseTreated(message);
    for (const warning of parsed.warnings) note(`traitées : ${warning}`);
    if (parsed.items === null) return { treatedQuestions: null, treatedQuestionsError: parsed.error };
    const { kept, ignored } = filterTreated(parsed.items, sentIdsOf(meta));
    for (const ignoredId of ignored) note(`traitées : id ${ignoredId} absent des questions envoyées, ignoré`);
    return { treatedQuestions: kept, treatedQuestionsError: parsed.error };
  } catch (error) {
    note(`traitées : bloc non lu (${(error as Error).message})`);
    return { treatedQuestions: null, treatedQuestionsError: 'bloc traitees non lu' };
  }
}

/**
 * Agenda et attentes (ADR-0055) : même règle que la to-do. Le bloc du message final est analysé et, s'il est exploitable,
 * écrit dans `agenda.json` ou `attentes.json` (écriture atomique, quel que soit le verdict) ; sinon une ligne `system` au
 * transcript. Ne lève jamais et ne touche ni au verdict ni à meta.json.
 */
function writeFeedCache(id: string, role: 'agenda' | 'attentes', message: string): void {
  const file = role === 'agenda' ? AGENDA_FILE : ATTENTES_FILE;
  try {
    let content: object | null;
    let error: string | null;
    let absent: true | undefined;
    if (role === 'agenda') {
      const found = extractAgenda(message);
      content = found.agenda === null ? null : agendaFileContent(found.agenda);
      ({ error, absent } = found);
    } else {
      const found = extractAttentes(message);
      content = found.attentes === null ? null : attentesFileContent(found.attentes);
      ({ error, absent } = found);
    }
    if (content === null) {
      appendTranscript(id, { stream: 'system', line: absent ? `${role} : aucun bloc ${role} dans le compte rendu, ${file} non écrit` : `${role} : bloc inexploitable (${error}), ${file} non écrit` });
      return;
    }
    writeJsonAtomic(runPath(id, file), content);
  } catch (error) {
    try {
      appendTranscript(id, { stream: 'system', line: `${role} : ${file} non écrit (${(error as Error).message})` });
    } catch {
      // Transcript indisponible : rien de plus à faire.
    }
  }
}

/**
 * To-do Notion (ADR-0030) : pour une action qui fournit `todo`, le bloc du message final est analysé et, s'il est
 * exploitable, écrit dans `todo.json` (écriture atomique, quel que soit le verdict). Sinon une ligne `system` au
 * transcript. Ne lève jamais et ne touche ni au verdict ni à meta.json.
 */
function writeTodoCache(id: string, message: string): void {
  try {
    const found = extractTodo(message);
    if (found.list === null) {
      appendTranscript(id, { stream: 'system', line: found.absent ? 'to-do : aucun bloc todo dans le compte rendu, todo.json non écrit' : `to-do : bloc inexploitable (${found.error}), todo.json non écrit` });
      return;
    }
    writeJsonAtomic(runPath(id, TODO_FILE), todoFileContent(found.list));
  } catch (error) {
    try {
      appendTranscript(id, { stream: 'system', line: `to-do : todo.json non écrit (${(error as Error).message})` });
    } catch {
      // Transcript indisponible : rien de plus à faire.
    }
  }
}

/**
 * Préparation d'un run claude (ADR-0019). Le dossier vient de l'identifiant du run reçu en argument, jamais du
 * meta.json. Rend ce dossier si claude peut partir ; sinon écrit l'issue (PANNE, coût nul, ou ARRETE) et rend null.
 * Le résultat de l'étape est écrit dans meta.json (`prepare`) avant toute issue.
 */
async function prepareStep(
  id: string,
  action: ClaudeAction & { prepare: PrepareStep },
  common: { onSpawn: (pid: number) => void; env: NodeJS.ProcessEnv; signal: AbortSignal; onKill: ReturnType<typeof logKill> },
): Promise<string | null> {
  if (!isRunIdShape(id)) throw new LaunchError(`identifiant de run invalide : ${JSON.stringify(id.slice(0, 80))}`);
  const dir = runPath(id, PREPARE_DIR_NAME);
  const outcome = await runPrepare(action, dir, { ...common, onLine: (event) => appendTranscript(id, event) });
  if (!updateOwn(id, { prepare: outcome.record, childPid: null })) return null;
  if (outcome.status === 'OK') return dir;
  if (outcome.status === 'ARRETE') {
    const request = readStopRequest(id) ?? unknownRequest();
    finishOwn(id, { status: 'ARRETE', cause: `${stopCause(request)}, pendant la préparation` }, `${requestedLabel(request)}\n\n${outcome.report}`, { costUsd: 0 });
    return null;
  }
  appendTranscript(id, { stream: 'system', line: `PANNE : ${outcome.record.cause}` });
  finishOwn(id, { status: 'PANNE', cause: outcome.record.cause }, outcome.report, { costUsd: 0 });
  return null;
}

function timeoutOutcome(timeoutMs: number, unresponsive = false): Outcome {
  return { status: 'TIMEOUT', cause: `dépassement du délai de ${formatDuration(timeoutMs)}${unresponsive ? ` ; ${NOT_RESPONDING}` : ''}` };
}

function timeoutNote(timeoutMs: number): string {
  return `Le run a dépassé ${formatDuration(timeoutMs)} : le process et ses enfants ont été arrêtés.`;
}

/** Process sorti de lui-même alors qu'un arrêt était demandé : l'issue normale l'emporte, la cause le note. */
function lateStop(outcome: Outcome, stop: StopRequest | null): Outcome {
  if (!stop) return outcome;
  return { ...outcome, cause: outcome.cause ? `${outcome.cause} ; arrêt demandé trop tard` : 'arrêt demandé trop tard' };
}

/** Issue d'un script : Stop qui a tué en premier → ARRETE ; timeout → TIMEOUT ; sinon STATUT ou code de sortie. */
export function scriptOutcome(result: Pick<ScriptResult, 'exitCode' | 'stdout' | 'timedOut' | 'stopped' | 'unresponsive'>, timeoutMs: number, stop: StopRequest | null = null): Outcome {
  if (result.stopped) return { status: 'ARRETE', cause: stopCause(stop ?? unknownRequest(), result.unresponsive) };
  if (result.timedOut) return timeoutOutcome(timeoutMs, result.unresponsive);
  const declared = parseStatusLine(result.stdout);
  if (declared) return lateStop(declared, stop);
  if (result.exitCode === 0) return lateStop({ status: 'OK', cause: null }, stop);
  return lateStop({ status: 'ECHEC', cause: `code de sortie ${result.exitCode ?? 'inconnu'}` }, stop);
}

function scriptReport(result: ScriptResult, timeoutMs: number, stop: StopRequest | null): string {
  if (result.stopped) {
    return stoppedReport(stop ?? unknownRequest(), { runner: true, unresponsive: result.unresponsive, output: result.stdout, errors: result.stderr });
  }
  const parts: string[] = [];
  if (result.timedOut) parts.push(timeoutNote(timeoutMs));
  parts.push(result.stdout.length > 0 ? result.stdout.join('\n') : '(aucune sortie)');
  if (result.stderr.length > 0) parts.push('## Erreurs\n\n```\n' + result.stderr.join('\n') + '\n```');
  return parts.join('\n\n');
}

/**
 * Le result fait foi ; le code de sortie n'est consulté qu'en son absence (ADR-0005, R13). Un claude arrêté n'a pas
 * de result : `stopped` est testé d'abord, jamais « sorti sans résultat ».
 */
export function claudeOutcome(run: Pick<ClaudeRun, 'exitCode' | 'timedOut' | 'stopped' | 'unresponsive' | 'result'> & Partial<Pick<ClaudeRun, 'stderrTail'>>, timeoutMs: number, stop: StopRequest | null = null): Outcome {
  if (run.stopped) return { status: 'ARRETE', cause: stopCause(stop ?? unknownRequest(), run.unresponsive) };
  if (run.timedOut) return timeoutOutcome(timeoutMs, run.unresponsive);
  const { result } = run;
  if (!result) return lateStop({ status: 'ECHEC', cause: stderrCause(run.exitCode, run.stderrTail ?? []) }, stop);
  // Limite d'usage (relevé d'AgentPO, Routine-Lib.ps1) : message court sans ligne STATUT. ECHEC dont la cause dit
  // quand relancer ; aucune reprise programmée (#23, décision d'Arnaud du 18 novembre 2026).
  const quota = quotaCause(typeof result.result === 'string' ? result.result : '');
  if (quota !== null) return lateStop({ status: 'ECHEC', cause: quota }, stop);
  if (result.is_error || (result.subtype && result.subtype !== 'success')) {
    // Reprise impossible (relevé du 9 novembre 2026) : result `error_during_execution`, `errors` porte le motif.
    const errors = Array.isArray(result.errors) ? result.errors.filter((item): item is string => typeof item === 'string') : [];
    if (errors.some((line) => SESSION_NOT_FOUND.test(line))) return lateStop({ status: 'ECHEC', cause: 'session introuvable' }, stop);
    // Le message dit la vraie cause (login expiré, relevé du 20 novembre 2026) ; le sous-type vaut souvent « success ».
    const said = typeof result.result === 'string' ? errorLine(result.result) : null;
    return lateStop({ status: 'ECHEC', cause: said ?? result.subtype ?? 'erreur signalée par claude' }, stop);
  }
  const declared = parseStatusLine((result.result ?? '').split(/\r?\n/), 1);
  return lateStop(declared ?? { status: 'INCONNU', cause: 'ligne STATUT absente en tête du message final' }, stop);
}

/** Texte de la limite d'usage de claude : « You've hit your limit · resets 3pm (Europe/Paris) », « usage limit reached|<epoch> ». */
const QUOTA = /(hit|reached) your .{0,40}limit|usage limit/i;
const QUOTA_RESET = /resets?\s+[^\n.·|]{1,60}/i;
const QUOTA_EPOCH = /\|(\d{10})\b/;

/**
 * Cause d'un run tombé sur la limite d'usage, ou null. Un rapport normal peut citer la phrase : seuls les messages
 * courts (3 000 caractères au plus) sans ligne STATUT comptent, comme dans l'ancien lanceur d'AgentPO.
 */
export function quotaCause(text: string, now = new Date()): string | null {
  if (text.length === 0 || text.length > 3000 || /^\W*STATUT\s*:/m.test(text) || !QUOTA.test(text)) return null;
  const epoch = QUOTA_EPOCH.exec(text);
  if (epoch) {
    const at = new Date(Number(epoch[1]) * 1000);
    const sameDay = at.toDateString() === now.toDateString();
    const time = at.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
    return `quota Claude atteint, remise à zéro ${sameDay ? `à ${time}` : `le ${at.toLocaleDateString('fr-FR')} à ${time}`} : relancer ensuite`;
  }
  const reset = QUOTA_RESET.exec(text);
  return `quota Claude atteint${reset ? `, ${reset[0].trim().replace(CONTROL_CHARS, ' ')}` : ''} : relancer après la remise à zéro`;
}

/** Motif d'une reprise impossible : session absente de ce PC (expirée, supprimée). */
const SESSION_NOT_FOUND = /No conversation found with session ID/i;
const CAUSE_MAX = 200;
const CONTROL_CHARS = /[\u0000-\u001f\u007f]/g;

/**
 * Cause d'un claude sorti sans result : motif connu d'abord (« session introuvable »), sinon la dernière ligne non
 * vide de stderr, sans caractère de contrôle, secrets masqués, 200 caractères au plus ; sans stderr, la cause générique.
 */
/** Première ligne non vide d'un message d'erreur de claude, secrets masqués, bornée ; null si vide. */
function errorLine(text: string): string | null {
  const first = text.split(/\r?\n/).map((line) => line.replace(CONTROL_CHARS, ' ').trim()).find((line) => line !== '');
  if (first === undefined) return null;
  const masked = maskSecrets(first, CAUSE_MAX);
  return masked.length > CAUSE_MAX ? `${masked.slice(0, CAUSE_MAX - 1)}…` : masked;
}

export function stderrCause(exitCode: number | null, tail: readonly string[]): string {
  const code = exitCode ?? 'inconnu';
  if (tail.some((line) => SESSION_NOT_FOUND.test(line))) return 'session introuvable';
  const last = [...tail].reverse().map((line) => line.replace(CONTROL_CHARS, ' ').trim()).find((line) => line !== '');
  if (!last) return `claude sorti en code ${code} sans résultat`;
  const masked = maskSecrets(last, CAUSE_MAX);
  return `claude sorti en code ${code} : ${masked.length > CAUSE_MAX ? `${masked.slice(0, CAUSE_MAX - 1)}…` : masked}`;
}

/** Meta du parent d'une suite, relu pour son coût par modèle (ADR-0042) ; illisible ou absent → null. */
function parentMetaForCost(parentRunId: string): RunMeta | null {
  if (!isRunIdShape(parentRunId)) return null;
  try {
    return normalizeMeta(JSON.parse(readFileSync(runPath(parentRunId, 'meta.json'), 'utf8').replace(/^﻿/, '')));
  } catch {
    return null;
  }
}

/** Coût de référence du parent d'une suite, relu dans son meta.json ; illisible ou absent → inconnu (null). */
function parentReferenceCost(parentRunId: string): number | null {
  if (!isRunIdShape(parentRunId)) return null;
  try {
    const parent = normalizeMeta(JSON.parse(stripBom(readFileSync(runPath(parentRunId, 'meta.json'), 'utf8'))));
    return parent ? referenceCost(parent) : null;
  } catch {
    return null;
  }
}

function claudeReport(run: ClaudeRun, timeoutMs: number, stop: StopRequest | null): string {
  if (run.stopped) {
    return stoppedReport(stop ?? unknownRequest(), {
      runner: true, unresponsive: run.unresponsive, lastMessage: run.result?.result ?? run.lastMessage,
      costUsd: run.result?.total_cost_usd ?? null,
    });
  }
  const parts: string[] = [];
  if (run.timedOut) parts.push(timeoutNote(timeoutMs));
  if (run.result?.result) parts.push(capReportBody(run.result.result));
  else parts.push('(aucun message final)');
  if (!run.result && run.stderrTail.length > 0) parts.push('## Erreurs\n\n```\n' + run.stderrTail.join('\n') + '\n```');
  return parts.join('\n\n');
}
