// Geste automatique (issue #44, ADR-0047) : lecture de `runs/` pour la suspension, la lignée et les suites existantes ;
// préparation de la suite de `agenticos continue --auto`, qui fait foi (tout est recalculé sous le verrou de la file) ;
// déclenchement par le worker en fin de run.
// Tout ce qui est relu (meta.json, marks.json, reponses.json, autonomie.json) est une donnée modifiable : revalidé ici.
// Les règles d'outil passées à claude restent les chaînes du registre (ADR-0015) ; aucun texte relu n'entre dans une ligne
// de commande : le worker ne passe au CLI que l'id du run et une empreinte de 64 hexadécimaux.

import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { currentConfig } from '../config.ts';
import { readAutonomy, levelOf } from '../autonomy/file.ts';
import type { AutonomyRead } from '../autonomy/file.ts';
import { autoGesture } from '../autonomy/rules.ts';
import type { AutoGesture, MeasuredDecision } from '../autonomy/rules.ts';
import { parseQualityMark } from '../quality/mark.ts';
import { loadPosteRegistry } from '../federation/poste.ts';
import type { ClaudeAction, ClaudeSnapshot } from '../registry/schema.ts';
import { ANSWERS_FILE, answersPrompt, readAnswersFile } from './answers.ts';
import { prepareAuthorization } from './authorize.ts';
import { buildContinuation } from './continue.ts';
import { proposalsFingerprint, readProposals } from './proposals.ts';
import { questionsFingerprint, readQuestions } from './questions.ts';
import {
  AGENTICOS_ROOT, appendTranscript, isRunIdShape, readAutoFollowUp, readRunAuto, runsDir, updateMeta,
} from './store.ts';
import type { AutoFollowUp, RunAuto, RunLink, RunMeta } from './store.ts';
import {
  closedReason, FAIL_CLOSED, listRuns, MAX_AUTO_SCAN_RUNS, readDecision, readJson, readJsonFile, readMetaFile, scanRuns, tryRead,
} from './reader.ts';
import type { RunsSnapshot } from './reader.ts';
import { isRecord } from '../util/guards.ts';

/** Préfixe de tout refus de `continue --auto` (code 2). */
export const AUTO_PREFIX = 'Automatique impossible : ';
/** Attente maximale de `continue --auto --detach` par le worker. */
export const AUTO_SPAWN_WAIT_MS = 60_000;
const CLI_PATH = path.join(AGENTICOS_ROOT, 'src', 'cli.ts');
/** Profondeur maximale suivie en remontant une lignée (garde contre une boucle de parentRunId réécrits). */
const MAX_LINEAGE_DEPTH = 100;

export interface AutoContext {
  decisions: MeasuredDecision[];
  lineageAuto: number;
  settled: string | null;
  /**
   * Lecture incomplète de `runs/` (dossier, meta.json, marks.json d'un run de l'action, ancêtre de la lignée) : raison,
   * ou null. Rien d'automatique tant qu'elle n'est pas nulle (échec fermé, revue de sécurité du 1er décembre 2026).
   */
  unreadable: string | null;
}

/**
 * Lit `runs/` pour un run : décisions mesurées d'Arnaud sur l'action (marques `qualite` revalidées), gestes
 * automatiques de la lignée (le run compris), et ce qui le dit déjà traité (suite, envoi, réponses envoyées, refus,
 * classement, décision mesurée). Échec fermé : un dossier illisible, un meta.json présent mais illisible, un marks.json
 * illisible d'un run de l'action, ou un ancêtre introuvable rendent `unreadable` ; un dossier sans meta.json (run en
 * création) est sauté. `snapshot` : l'instantané de la section critique (#189), qui remplace `dir`.
 */
export function collectAutoContext(
  run: Pick<RunMeta, 'id' | 'actionId'>, now: number, dir: string = runsDir(), snapshot?: RunsSnapshot,
): AutoContext {
  const closed = (reason: string): AutoContext => ({ decisions: [], lineageAuto: 0, settled: null, unreadable: `runs/ illisible : ${reason} : rien d’automatique` });
  if (snapshot) dir = snapshot.dir;
  const scan = scanRuns({ dir, ...(snapshot && { snapshot }), accept: isRunIdShape, listError: 'fail', max: MAX_AUTO_SCAN_RUNS, policy: FAIL_CLOSED });
  if (!scan.ok) return closed(closedReason(scan.failure, `plus de ${MAX_AUTO_SCAN_RUNS} runs`));
  const metas = new Map<string, RunMeta>();
  for (const { name, meta } of scan.runs) metas.set(name, meta);
  const decisions: MeasuredDecision[] = [];
  let settled: string | null = null;
  for (const meta of metas.values()) {
    if (meta.actionId === run.actionId) {
      const marks = readJsonFile(path.join(dir, meta.id, 'marks.json'));
      if (!marks.ok && !marks.missing) return closed(`marks.json de ${meta.id} (${marks.error})`);
      const mark = marks.ok && isRecord(marks.value) ? parseQualityMark(marks.value.qualite, now) : null;
      if (marks.ok && !isRecord(marks.value)) return closed(`marks.json de ${meta.id} (forme invalide)`);
      if (mark !== null) decisions.push({ runId: meta.id, mark });
      if (meta.id === run.id && marks.ok && isRecord(marks.value)) {
        if (marks.value.qualite !== undefined) settled ??= 'le run est déjà décidé';
        else if (readDecision(marks.value.decision).present) settled ??= 'le run est refusé ou classé';
      }
    }
    if (settled === null && meta.parentRunId === run.id) settled = `le run a déjà une suite (${meta.id})`;
    if (settled === null && meta.questionsFrom?.runId === run.id) settled = `les questions du run sont envoyées (${meta.id})`;
  }
  if (settled === null) {
    const file = path.join(dir, run.id, ANSWERS_FILE);
    if (existsSync(file)) {
      const answers = tryRead(() => readAnswersFile(readJson(file)));
      if (answers === null) settled = 'reponses.json illisible';
      else if (answers.sentAt) settled = 'réponses déjà envoyées';
    }
  }
  let lineageAuto = 0;
  let cursor: string | null = run.id;
  for (let depth = 0; cursor !== null; depth++) {
    if (depth >= MAX_LINEAGE_DEPTH) return closed('lignée trop longue');
    const meta = metas.get(cursor);
    if (!meta) {
      // Le run lui-même absent de runs/ (test, run d'un autre dossier) : rien de plus à remonter ; un ancêtre absent ferme.
      if (cursor === run.id) break;
      return closed(`lignée : ancêtre ${cursor} introuvable`);
    }
    if (readRunAuto(meta.auto) !== null) lineageAuto += 1;
    cursor = meta.parentRunId;
  }
  return { decisions, lineageAuto, settled, unreadable: null };
}

/**
 * Suite automatique d'un run déjà créée (après un délai d'attente dépassé) : premier run de l'action dont le meta.json
 * porte `parentRunId` = `id` et un champ `auto` valide ; null sinon, ou si la lecture échoue.
 */
export function findAutoChild(id: string, actionId: string, dir: string = runsDir()): string | null {
  const listed = listRuns({ dir, accept: (name) => isRunIdShape(name) && name !== id, actionId, sorted: true, listError: 'empty' });
  for (const name of listed.ok ? listed.names : []) {
    const meta = readMetaFile(path.join(dir, name, 'meta.json'));
    if (meta !== null && meta.id === name && meta.parentRunId === id && readRunAuto(meta.auto) !== null) return name;
  }
  return null;
}

export type AutoPlan = Extract<AutoGesture, { gesture: string }> & { expect: string };

/** Geste automatique d'un run fini relu, avec l'empreinte de ce qu'il porte ; ou la raison de n'en faire aucun. */
export function planAuto(
  run: RunMeta, registryAction: ClaudeAction | undefined, read: AutonomyRead, ctx: AutoContext,
): AutoPlan | { skip: string; automatic: boolean } {
  const questions = run.status === 'A_REPONDRE' ? readQuestions(run.questions) : null;
  const proposals = run.status === 'A_VALIDER' && run.proposals != null ? readProposals(run.proposals) : null;
  const gesture = autoGesture({
    status: run.status, runner: run.runner, actionId: run.actionId, read, decisions: ctx.decisions, lineageAuto: ctx.lineageAuto,
    settled: registryAction === undefined ? 'action retirée du registre ou invalide' : ctx.unreadable ?? ctx.settled,
    questions, proposals, registryTools: registryAction?.proposableTools,
    snapshotTools: (run.action as ClaudeAction | undefined)?.proposableTools,
  });
  if ('skip' in gesture) return gesture;
  const expect = gesture.gesture === 'repondre' ? questionsFingerprint(questions!) : proposalsFingerprint(proposals!);
  return { ...gesture, expect };
}

const signature = (plan: AutoPlan): string =>
  JSON.stringify([plan.gesture, plan.expect, plan.gesture === 'repondre' ? plan.ids : plan.allow]);

export interface PreparedAuto {
  ok: true;
  snapshot: ClaudeSnapshot;
  link: RunLink;
  /**
   * Sous le verrou de la file : tout est relu et recalculé, `runs/` depuis l'instantané de la section critique (#189) ;
   * message de refus complet, ou null.
   */
  guard: (runs?: RunsSnapshot) => string | null;
}

/**
 * Prépare la suite d'un `continue --auto` : plan, empreinte égale à `expect`, consigne (réponses) ou autorisation
 * (`prepareAuthorization`, suite `chief`, outils du registre), champ `auto`. La garde relit le meta.json du parent,
 * `autonomie.json` et `runs/`, et refuse si le geste n'est plus exactement le même.
 */
export function prepareAuto(
  parent: RunMeta, registryAction: ClaudeAction, expect: string,
  io: {
    parentId: string;
    warn?: (line: string) => void;
    now?: () => Date;
    readParent?: (id: string) => RunMeta | null;
    read?: () => AutonomyRead;
    context?: (run: RunMeta, runs?: RunsSnapshot) => AutoContext;
  },
): PreparedAuto | { ok: false; reason: string } {
  const now = io.now ?? (() => new Date());
  const read = io.read ?? (() => readAutonomy());
  const context = io.context ?? ((run: RunMeta, runs?: RunsSnapshot) => collectAutoContext(run, now().getTime(), runsDir(), runs));
  const plan = planAuto(parent, registryAction, read(), context(parent));
  if ('skip' in plan) return { ok: false, reason: plan.skip };
  if (plan.expect !== expect) return { ok: false, reason: 'les questions ou propositions du run ont changé' };
  const at = now().toISOString();
  const readParent = io.readParent ?? ((id: string) => readMetaFile(path.join(runsDir(), id, 'meta.json')));
  const recheck = (runs?: RunsSnapshot): string | null => {
    const current = readParent(parent.id);
    if (current === null) return `${AUTO_PREFIX}run illisible : ${parent.id}`;
    const again = planAuto(current, registryAction, read(), context(current, runs));
    if ('skip' in again) return `${AUTO_PREFIX}${again.skip}`;
    if (signature(again) !== signature(plan)) return `${AUTO_PREFIX}le geste a changé pendant la préparation`;
    return null;
  };
  if (plan.gesture === 'autoriser') {
    const prepared = prepareAuthorization(parent, registryAction, plan.allow, '', expect, {
      parentId: io.parentId, now, automatic: true, ...(io.warn && { warn: io.warn }),
    });
    if (!prepared.ok) return prepared;
    const auto: RunAuto = { geste: 'autoriser', niveau: 'automatique', fingerprint: plan.expect, allowed: [...plan.allow], at };
    return {
      ok: true, snapshot: prepared.snapshot, link: { ...prepared.link, auto },
      guard: (runs?: RunsSnapshot) => recheck(runs) ?? prepared.guard(runs),
    };
  }
  let prompt: string;
  try {
    prompt = answersPrompt(readQuestions(parent.questions)!, plan.answers, '', undefined, currentConfig().values.operatorName, true);
  } catch (error) {
    return { ok: false, reason: (error as Error).message };
  }
  const snapshot = buildContinuation(parent, prompt, registryAction, [], { ...(io.warn && { warn: io.warn }), parentId: io.parentId });
  const auto: RunAuto = { geste: 'repondre', niveau: 'automatique', fingerprint: plan.expect, ids: [...plan.ids], at };
  return {
    ok: true, snapshot,
    link: { parentRunId: parent.id, rootRunId: parent.rootRunId ?? parent.id, auto },
    guard: recheck,
  };
}

// --- déclenchement par le worker ----------------------------------------------------------------------------------

export interface CliOutcome { code: number | null; stdout: string; stderr: string; timedOut: boolean }
export type CliSpawner = (args: string[]) => Promise<CliOutcome>;

/** Lance le CLI (node par son chemin absolu, jamais un shell) et attend sa sortie, bornée. Sortie gardée à 8 Ko. */
export const spawnCli: CliSpawner = (args) => new Promise((resolve) => {
  const env = { ...process.env };
  delete env.AGENTICOS_PARENT_PID;
  let child;
  try {
    child = spawn(process.execPath, [CLI_PATH, ...args], { cwd: AGENTICOS_ROOT, env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  } catch (error) {
    resolve({ code: null, stdout: '', stderr: (error as Error).message, timedOut: false });
    return;
  }
  let stdout = '';
  let stderr = '';
  const keep = (into: string, chunk: Buffer) => (into.length < 8192 ? into + chunk.toString('utf8') : into);
  child.stdout?.on('data', (chunk: Buffer) => (stdout = keep(stdout, chunk)));
  child.stderr?.on('data', (chunk: Buffer) => (stderr = keep(stderr, chunk)));
  let done = false;
  const timer = setTimeout(() => {
    if (done) return;
    done = true;
    resolve({ code: null, stdout, stderr, timedOut: true });
  }, AUTO_SPAWN_WAIT_MS);
  child.once('error', (error) => {
    if (done) return;
    done = true;
    clearTimeout(timer);
    resolve({ code: null, stdout, stderr: `${stderr}${error.message}`, timedOut: false });
  });
  child.once('close', (code) => {
    if (done) return;
    done = true;
    clearTimeout(timer);
    resolve({ code, stdout, stderr, timedOut: false });
  });
});

/**
 * Raison d'un refus du CLI : la ligne « Automatique impossible : … » si elle existe (un avertissement peut la précéder),
 * sinon la dernière ligne non vide ; sans préfixe, bornée.
 */
function refusalOf(stderr: string): string {
  const lines = stderr.split(/\r?\n/).map((item) => item.trim()).filter((item) => item !== '');
  const line = lines.find((item) => item.startsWith(AUTO_PREFIX)) ?? lines.at(-1) ?? 'refus sans raison';
  const text = line.startsWith(AUTO_PREFIX) ? line.slice(AUTO_PREFIX.length) : line;
  return text.length > 300 ? `${text.slice(0, 299)}…` : text;
}

/** Issue lue de la sortie de `continue --auto --detach`. Pur. */
export function followUpOf(result: CliOutcome, at: string): AutoFollowUp {
  if (result.timedOut) return { at, outcome: 'erreur', reason: `continue --auto sans réponse en ${AUTO_SPAWN_WAIT_MS / 1000} s` };
  const child = /^Run (\S+)/m.exec(result.stdout)?.[1];
  if (result.code === 0 && child !== undefined && isRunIdShape(child)) return { at, outcome: 'lance', childRunId: child };
  if (result.code === 2 || result.code === 4) return { at, outcome: 'refuse', reason: result.code === 4 ? 'une suite tourne déjà' : refusalOf(result.stderr) };
  return { at, outcome: 'erreur', reason: refusalOf(result.stderr || `code de sortie ${result.code ?? 'inconnu'}`) };
}

/**
 * Fin de run (worker) : si le run finit `A_REPONDRE` ou `A_VALIDER` et que son action est au niveau `automatique`,
 * calcule le geste et lance `agenticos continue <id> --auto --expect <empreinte> --detach`, puis écrit `autoFollowUp`
 * dans son propre meta.json. Toute autre action : rien lu de plus que `autonomie.json`, rien écrit. Ne lève jamais.
 */
export async function runAutoFollowUp(
  id: string,
  io: { spawnCli?: CliSpawner; now?: () => Date; registryFile?: string } = {},
): Promise<AutoFollowUp | null> {
  try {
    const run = readMetaFile(path.join(runsDir(), id, 'meta.json'));
    if (run === null || run.id !== id || (run.status !== 'A_REPONDRE' && run.status !== 'A_VALIDER') || run.runner !== 'claude') return null;
    const read = readAutonomy();
    if (read.state === 'invalid' || levelOf(read.file, run.actionId) !== 'automatique') return null;
    const now = io.now ?? (() => new Date());
    const registry = loadPosteRegistry(io.registryFile ?? currentConfig().values.registry);
    const declared = registry.actions.find((action) => action.id === run.actionId && action.runner === 'claude') as ClaudeAction | undefined;
    const plan = planAuto(run, declared, read, collectAutoContext(run, now().getTime()));
    let follow: AutoFollowUp;
    if ('skip' in plan) {
      if (!plan.automatic) return null;
      follow = { at: now().toISOString(), outcome: 'refuse', reason: plan.skip.length > 300 ? `${plan.skip.slice(0, 299)}…` : plan.skip };
    } else {
      const result = await (io.spawnCli ?? spawnCli)(['continue', '--auto', '--expect', plan.expect, '--detach', '--', id]);
      follow = followUpOf(result, now().toISOString());
      if (result.timedOut) {
        // Le CLI a pu créer la suite avant le délai : la trace dit ce qui est sur le disque.
        const child = findAutoChild(id, run.actionId);
        if (child !== null) follow = { at: follow.at, outcome: 'lance', childRunId: child };
      }
    }
    updateMeta(id, { autoFollowUp: follow });
    appendTranscript(id, {
      stream: 'system',
      line: follow.outcome === 'lance' ? `geste automatique : suite ${follow.childRunId}` : `geste automatique ${follow.outcome === 'refuse' ? 'non fait' : 'en échec'} : ${follow.reason ?? ''}`,
    });
    return follow;
  } catch (error) {
    try {
      appendTranscript(id, { stream: 'system', line: `geste automatique en échec : ${(error as Error).message.slice(0, 300)}` });
    } catch {
      // Rien d'écrit possible : le run est déjà final.
    }
    return null;
  }
}
