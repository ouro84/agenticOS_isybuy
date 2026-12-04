// Continuer un run claude : préconditions, instantané de la suite, fichier de session, coût différentiel (ADR-0012).
// Fonctions pures aux E/S injectées : le CLI (qui fait foi) et le serveur (vue `continuable`, refus rapide) partagent
// la même définition.

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { currentConfig } from '../config.ts';
import { isSkillMode, SESSION_ID_PATTERN } from '../registry/schema.ts';
import type { Action, ClaudeAction, ClaudeSnapshot } from '../registry/schema.ts';
import { isModelChoice, isModelId } from './model.ts';
import type { DefaultModel } from './model.ts';
import { addDirProblem, sameDir } from './params.ts';
import type { ParamValues } from './params.ts';
import { isFinal } from './status.ts';
import { PREPARE_DIR_NAME } from '../runners/prepare.ts';
import { isForeignHost, isRunIdShape, normalizeMeta, runPath } from './store.ts';
import type { RunMeta } from './store.ts';

/** Taille maximale d'une consigne de suite, en octets UTF-8 (ADR-0012). */
export const MAX_CONTINUE_PROMPT_BYTES = 64 * 1024;

/** Codes stables d'un refus de Continuer ; la raison en français accompagne chacun. */
export type ContinueRefusal =
  | 'not-final'
  | 'not-claude'
  | 'no-session'
  | 'bad-session-id'
  | 'foreign-host'
  | 'cwd-missing'
  | 'cwd-changed'
  | 'action-missing'
  | 'session-missing'
  | 'fork-unconfirmed';

export type Continuability = { ok: true } | { ok: false; code: ContinueRefusal; reason: string };

/**
 * Consigne d'une suite à partir de ses octets : 64 Ko au plus (comptés avant décodage), BOM retiré, UTF-8 strict, sans
 * NUL, non vide hors espaces. Les fins de ligne (CRLF) sont gardées telles quelles.
 */
export function decodePrompt(bytes: Uint8Array): { prompt: string } | { error: string } {
  if (bytes.length > MAX_CONTINUE_PROMPT_BYTES) return { error: 'consigne trop longue (64 Ko au plus)' };
  let start = 0;
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) start = 3;
  let prompt: string;
  try {
    prompt = new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(start));
  } catch {
    return { error: 'consigne en UTF-8 invalide' };
  }
  if (prompt.includes('\u0000')) return { error: 'consigne : caractère NUL refusé' };
  if (prompt.trim() === '') return { error: 'consigne vide' };
  return { prompt };
}

/** Dossier de configuration de claude : `CLAUDE_CONFIG_DIR` résolu, sinon `~/.claude`. */
export function claudeConfigDir(env: NodeJS.ProcessEnv = process.env): string {
  const override = env.CLAUDE_CONFIG_DIR?.trim();
  return override ? path.resolve(override) : path.join(homedir(), '.claude');
}

export type SessionLookup = { path: string } | { path: null; error?: string };

/**
 * Fichier d'une session claude : `<configDir>/projects/<projet>/<sessionId>.jsonl`. Le nom du dossier de projet
 * dépend du cwd encodé par claude ; on parcourt donc les dossiers de `projects`. Identifiant hors motif → absent.
 */
export function sessionFileExists(sessionId: string, configDir: string): SessionLookup {
  if (!SESSION_ID_PATTERN.test(sessionId)) return { path: null };
  const projects = path.join(configDir, 'projects');
  let entries;
  try {
    entries = readdirSync(projects, { withFileTypes: true });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { path: null };
    return { path: null, error: 'fichiers de session illisibles' };
  }
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const file = path.join(projects, entry.name, `${sessionId}.jsonl`);
    try {
      if (statSync(file).isFile()) return { path: file };
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code !== 'ENOENT' && code !== 'ENOTDIR') return { path: null, error: 'fichiers de session illisibles' };
    }
  }
  return { path: null };
}

function isDirectory(dir: string): boolean {
  try {
    return statSync(dir).isDirectory();
  } catch {
    return false;
  }
}

export interface ContinueContext {
  /** Actions valides du registre courant (une action invalide n'y figure pas). */
  actions: readonly Action[];
  host: string;
  configDir: string;
  isDirectory?: (dir: string) => boolean;
  findSession?: (sessionId: string, configDir: string) => SessionLookup;
}

const refuse = (code: ContinueRefusal, reason: string): Continuability => ({ ok: false, code, reason });

/** Même chemin une fois résolu ; sans casse sous Windows. */
function samePath(a: string, b: string): boolean {
  const norm = (value: string) => {
    const resolved = path.resolve(value);
    return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
  };
  return norm(a) === norm(b);
}

/**
 * Le run peut-il être continué ? Ordre : final, runner claude, session présente puis conforme, machine, dossier de
 * travail, action encore déclarée (valide, runner claude), fichier de session. Le parent reçu est déjà passé par
 * markOrphan (un run au worker mort est ECHEC, donc continuable).
 */
export function checkContinuable(
  parent: Pick<RunMeta, 'status' | 'runner' | 'sessionId' | 'host' | 'actionId' | 'action'>,
  ctx: ContinueContext,
): Continuability {
  if (!isFinal(parent.status)) return refuse('not-final', 'run en cours : attendre sa fin avant de le continuer');
  if (parent.runner !== 'claude') return refuse('not-claude', 'seul un run claude se continue');
  if (!parent.sessionId) return refuse('no-session', 'aucune session claude enregistrée pour ce run');
  if (!SESSION_ID_PATTERN.test(parent.sessionId)) return refuse('bad-session-id', 'identifiant de session invalide');
  if (isForeignHost(parent, ctx.host)) {
    return refuse('foreign-host', `run d’une autre machine (${parent.host}) : sa session n’existe que là-bas`);
  }
  const cwd = parent.action?.cwd ?? '';
  if (!cwd || !(ctx.isDirectory ?? isDirectory)(cwd)) return refuse('cwd-missing', `dossier de travail introuvable : ${cwd || '(vide)'}`);
  const declared = ctx.actions.find((action) => action.id === parent.actionId);
  if (!declared) return refuse('action-missing', `action retirée du registre ou invalide : ${parent.actionId}`);
  if (declared.runner !== 'claude') return refuse('action-missing', `l’action ${parent.actionId} n’est plus une action claude`);
  // Le cwd porte des permissions (.claude/settings.json, ADR-0006) : celui du parent doit rester celui du registre,
  // sinon un meta.json modifié donnerait à la suite plus de droits que son parent (revue 03-03).
  if (!samePath(cwd, declared.cwd)) {
    return refuse('cwd-changed', `dossier de travail différent de celui déclaré au registre (${declared.cwd})`);
  }
  const session = (ctx.findSession ?? sessionFileExists)(parent.sessionId, ctx.configDir);
  if (session.path === null) {
    return refuse('session-missing', session.error ?? 'session claude introuvable sur ce PC (expirée après 30 jours, ou supprimée)');
  }
  return { ok: true };
}

/** Note placée en tête de la consigne d'une suite dont le parent a été interrompu. */
export function interruptionNote(status: string): string | null {
  if (status === 'ARRETE') return 'Note d’iZy OS : le run précédent a été arrêté à la demande avant sa fin ; son travail a pu être fait en partie.';
  if (status === 'TIMEOUT') return 'Note d’iZy OS : le run précédent a dépassé son délai et a été arrêté ; son travail a pu être fait en partie.';
  return null;
}

/**
 * Dossiers en plus d'une suite (ADR-0022) : les dossiers littéraux (sans `{{param}}`) que l'action du registre déclare
 * au départ de la suite et qui passent encore les contrôles du lancement (absolu, existant, dossier, ni racine de
 * volume ni chemin d'appareil). Un dossier ajouté au registre depuis le parent est donc gagné. Une entrée `{{param}}`
 * n'est jamais reconduite : sa valeur ne se lit que dans le meta.json du parent, synchronisé donc modifiable, et rien
 * d'autre ne l'atteste. Chaque dossier du parent absent de la suite est signalé par `warn`. Le chemin gardé est celui
 * du registre, jamais la graphie du meta.json.
 */
function continuationAddDirs(
  parent: Pick<RunMeta, 'action'>,
  registryAction: ClaudeAction,
  isDirectory: ((dir: string) => boolean | null) | undefined,
  warn: (line: string) => void,
): string[] {
  const kept: string[] = [];
  for (const entry of registryAction.addDirs ?? []) {
    if (entry.includes('{{') || entry.includes('}}') || addDirProblem(entry, isDirectory) !== null) continue;
    const resolved = path.resolve(entry);
    if (!kept.includes(resolved)) kept.push(resolved);
  }
  const inherited: unknown = (parent.action as ClaudeAction).addDirs;
  if (Array.isArray(inherited)) {
    for (const dir of inherited) {
      if (typeof dir === 'string' && !kept.some((candidate) => sameDir(candidate, dir))) {
        warn(`Avertissement : dossier autorisé non reconduit dans la suite : ${dir}`);
      }
    }
  }
  return kept;
}

/**
 * Dossier préparé qu'une suite garde lisible (ADR-0019), ou null : seulement si l'action du registre déclare encore
 * une préparation. Le parent est l'identifiant passé à `agenticos continue` (déjà validé), jamais celui du meta.json.
 * Sans dossier à lui (suite d'une suite), on prend celui de la racine lue dans le meta.json du parent, à condition que
 * la chaîne des `parentRunId` y mène depuis le parent et que chaque maillon soit un run de la même action.
 * Identifiant de forme valide et dossier existant dans tous les cas.
 */
function inheritedPreparedDir(
  parentId: string | undefined,
  rootRunId: unknown,
  registryAction: ClaudeAction,
  isDirectory: ((dir: string) => boolean | null) | undefined,
  pathOf: (id: string, file?: string) => string,
  readLink: (id: string) => RunLinkInfo | null,
): string | null {
  if (registryAction.prepare === undefined || parentId === undefined || !isRunIdShape(parentId)) return null;
  const dirOf = (id: string): string | null => {
    const dir = path.resolve(pathOf(id, PREPARE_DIR_NAME));
    return addDirProblem(dir, isDirectory) === null ? dir : null;
  };
  const own = dirOf(parentId);
  if (own !== null) return own;
  // Racine lue dans le meta.json du parent : retenue seulement si la chaîne des parentRunId y mène vraiment depuis le
  // parent et si chaque maillon, racine comprise, est un run de la même action.
  if (typeof rootRunId !== 'string' || !isRunIdShape(rootRunId) || rootRunId === parentId) return null;
  let current = parentId;
  for (let step = 0; step < MAX_CHAIN_STEPS; step++) {
    const link = readLink(current);
    if (link === null || link.actionId !== registryAction.id) return null;
    if (current === rootRunId) return link.parentRunId === null ? dirOf(rootRunId) : null;
    if (link.parentRunId === null || !isRunIdShape(link.parentRunId)) return null;
    current = link.parentRunId;
  }
  return null;
}

/** Longueur maximale d'une chaîne de suites remontée pour retrouver la racine. */
const MAX_CHAIN_STEPS = 50;

/** Ce qu'il faut d'un meta.json pour remonter une chaîne de suites. */
export interface RunLinkInfo {
  actionId: string;
  parentRunId: string | null;
}

/** Lien d'un run relu de son meta.json ; null s'il est illisible. */
function readRunLink(id: string): RunLinkInfo | null {
  try {
    const meta = normalizeMeta(JSON.parse(readFileSync(runPath(id, 'meta.json'), 'utf8').replace(/^﻿/, '')));
    return meta ? { actionId: meta.actionId, parentRunId: meta.parentRunId } : null;
  } catch {
    return null;
  }
}

/**
 * Instantané de la suite : celui du parent (cwd, stateOf, outputs), consigne remplacée telle quelle (jamais
 * substituée), délai pris à l'action du registre et modèle selon `continuationModel` (amende ADR-0012, ADR-0015 : un
 * meta.json modifié ne change ni l'un ni l'autre, hors choix en liste fermée et suite autorisée sous fiche, ADR-0042), note d'interruption en tête si besoin, outils = ceux de l'action du registre au départ de la
 * suite (ADR-0022, ordre du registre) puis `extraTools`, `resume` = session du parent. Outils proposables :
 * ceux de l'action du registre au départ de la suite (ADR-0022) ; `io.noProposals`
 * les force à vide (une suite autorisée ne propose pas à son tour, ADR-0015).
 * Mode skill : gardé si le parent l'était et que l'action du registre l'est encore, avec le marqueur du registre
 * (`skill` ou `skillFile`) ; le runner met alors le préambule en prompt système et la consigne seule sur stdin, sans
 * `/skill`. Ni le marqueur ni les dossiers en plus ne viennent du seul meta.json du parent (`continuationAddDirs`) ;
 * `io.warn` reçoit une ligne par dossier du parent que la suite ne reprend pas (le CLI l'écrit sur stderr).
 */
export function buildContinuation(
  parent: Pick<RunMeta, 'status' | 'sessionId' | 'action'> & {
    params?: ParamValues; id?: string; rootRunId?: string | null; modelChoice?: unknown; model?: unknown;
  },
  prompt: string,
  registryAction: ClaudeAction,
  extraTools: readonly string[] = [],
  io: {
    isDirectory?: (dir: string) => boolean | null; warn?: (line: string) => void; noProposals?: boolean;
    /** Chemin d'un fichier de run (tests) ; `runPath` du store par défaut. */
    runPath?: (id: string, file?: string) => string;
    /**
     * Identifiant du parent tel que passé à `agenticos continue` (forme déjà validée) : seule source du dossier préparé
     * hérité (ADR-0019). Absent : la suite n'hérite d'aucun dossier préparé.
     */
    parentId?: string;
    /** Lien d'un run relu de son meta.json (tests) ; lecture de `runs/<id>/meta.json` par défaut. */
    readLink?: (id: string) => RunLinkInfo | null;
    /**
     * Suite autorisée (ADR-0023) : elle joue le rôle du chef, part sans la fiche d'agent du registre et porte `chief`.
     * Posé par « Autoriser et continuer » seulement.
     */
    chief?: boolean;
    /** `defaultModel` de la configuration (tests) ; celui de `currentConfig()` par défaut. */
    defaultModel?: DefaultModel;
  } = {},
): ClaudeSnapshot {
  const base = parent.action as ClaudeAction;
  // Outils du registre au départ de la suite (ADR-0022), jamais ceux du meta.json du parent, puis les outils cochés.
  const allowedTools: string[] = [];
  for (const tool of [...registryAction.allowedTools, ...extraTools]) if (!allowedTools.includes(tool)) allowedTools.push(tool);
  // Outils proposables du registre au départ de la suite (ADR-0022), comme les outils ; aucun pour une suite autorisée.
  const proposableTools = io.noProposals ? [] : [...new Set(registryAction.proposableTools ?? [])];
  const note = interruptionNote(parent.status);
  const {
    promptFile: _unused, skill: _skill, skillFile: _skillFile, skillArgs: _skillArgs, addDirs: _addDirs, model: _model, timeoutMs: _timeoutMs,
    prepare: _prepare, mcp: _mcp, hooks: _hooks, settingSources: _settingSources, agent: _agent, chief: _chief, provides: _provides, subjectContext: _subjectContext, activeSubjectsContext: _activeSubjectsContext, followupSubjectsContext: _followupSubjectsContext,
    // Corrections (ADR-0046) : la suite reprend la session, qui a déjà vu le fichier du premier run ; jamais reprises.
    corrections: _corrections,
    // Sonde d'événements (ADR-0052) : une suite ne déclenche rien ; la table n'est jamais reprise du parent.
    declenche: _declenche, ...rest
  } = base as ClaudeSnapshot;
  const skillMode = isSkillMode(base) && isSkillMode(registryAction);
  const addDirs = continuationAddDirs(parent, registryAction, io.isDirectory, io.warn ?? (() => {}));
  // Préparation (ADR-0019) : jamais rejouée ; le dossier préparé du parent (ou de la racine de la chaîne) reste lisible.
  const prepared = inheritedPreparedDir(
    io.parentId, parent.rootRunId, registryAction, io.isDirectory, io.runPath ?? runPath, io.readLink ?? readRunLink,
  );
  if (prepared !== null && !addDirs.some((dir) => sameDir(dir, prepared))) addDirs.push(prepared);
  return {
    ...rest,
    // Identité de l'action prise au registre, jamais au meta.json (synchronisé, donc modifiable) : l'id donne le nom
    // du dossier du run (revue 03-03).
    id: registryAction.id,
    provider: registryAction.provider,
    label: registryAction.label,
    runner: 'claude',
    timeoutMs: registryAction.timeoutMs,
    ...withModel(continuationModel(parent, registryAction, io.chief === true, io.defaultModel ?? currentConfig().values.defaultModel)),
    prompt: note ? `${note}\n\n${prompt}` : prompt,
    allowedTools,
    proposableTools,
    // Isolement pris au registre, jamais au meta.json du parent (ADR-0019).
    ...(registryAction.mcp !== undefined && { mcp: registryAction.mcp }),
    // Hooks pris au registre (ADR-0033), comme l'isolement.
    ...(registryAction.hooks !== undefined && { hooks: registryAction.hooks }),
    ...(registryAction.settingSources !== undefined && { settingSources: [...registryAction.settingSources] }),
    // Contexte du sujet pris au registre (ADR-0044), jamais au meta.json du parent ; le sujet vient du run (meta.subjectId).
    ...(registryAction.subjectContext === true && { subjectContext: true }),
    // Sujets actifs pris au registre (ADR-0053), jamais au meta.json du parent.
    ...(registryAction.activeSubjectsContext === true && { activeSubjectsContext: true }),
    ...(registryAction.followupSubjectsContext === true && { followupSubjectsContext: true }),
    // Fiche d'agent prise au registre (ADR-0021), comme l'isolement ; aucune pour une suite autorisée (ADR-0023).
    ...(io.chief === true ? { chief: true as const } : registryAction.agent !== undefined && { agent: registryAction.agent }),
    ...(skillMode && registryAction.skill !== undefined && { skill: registryAction.skill }),
    ...(skillMode && registryAction.skill === undefined && { skillFile: registryAction.skillFile }),
    ...(addDirs.length > 0 && { addDirs }),
    resume: parent.sessionId ?? '',
  };
}

/**
 * Modèle d'une suite (ADR-0042) : choix du parent (relu, liste fermée), puis `model:` du registre ; sous fiche d'agent,
 * aucun (la reprise garde la fiche et son modèle). Seule exception à « le modèle vient du registre » (ADR-0015) : une
 * suite autorisée d'une action sous fiche part sans la fiche (ADR-0023) et reprend le modèle relevé sur le parent
 * (`system/init`, forme revérifiée), que la fiche avait fixé. Sinon `defaultModel`.
 */
export function continuationModel(
  parent: { modelChoice?: unknown; model?: unknown }, registryAction: Pick<ClaudeAction, 'model' | 'agent'>, chief: boolean, defaultModel: DefaultModel,
): string | undefined {
  if (isModelChoice(parent.modelChoice)) return parent.modelChoice;
  if (registryAction.model !== undefined) return registryAction.model;
  if (registryAction.agent !== undefined) {
    if (!chief) return undefined;
    if (isModelId(parent.model)) return parent.model;
  }
  return defaultModel === 'inherit' ? undefined : defaultModel;
}

const withModel = (model: string | undefined): { model?: string } => (model === undefined ? {} : { model });

/** Coût de référence d'un parent : rapporté par claude s'il est connu, sinon coût enregistré. */
export function referenceCost(parent: Pick<RunMeta, 'costUsd'> & { reportedCostUsd?: number | null }): number | null {
  return parent.reportedCostUsd ?? parent.costUsd ?? null;
}

const round = (value: number) => Math.round(value * 1e10) / 1e10;

/**
 * Coût propre d'une suite. Le coût rapporté d'une reprise inclut les runs précédents : costUsd = rapporté − parent.
 * Parent sans coût connu → rapporté. Rapporté inférieur au parent → rapporté, jamais 0, avec une note.
 */
export function differentialCost(reported: number | null, parentReported: number | null): { costUsd: number | null; note: string | null } {
  if (reported === null) return { costUsd: null, note: null };
  if (parentReported === null) return { costUsd: reported, note: null };
  if (reported < parentReported) {
    return { costUsd: reported, note: 'coût rapporté inférieur à celui du parent : règle différentielle non appliquée' };
  }
  return { costUsd: round(reported - parentReported), note: null };
}

/** Coût par modèle de référence d'un parent (ADR-0042) : rapporté s'il est connu, sinon enregistré. */
export function referenceCostByModel(parent: Pick<RunMeta, 'costByModel' | 'reportedCostByModel'>): Record<string, number> | null {
  return parent.reportedCostByModel ?? parent.costByModel ?? null;
}

/**
 * Coût par modèle propre d'une suite (ADR-0042) : `modelUsage` d'une reprise est cumulé sur la session, comme
 * `total_cost_usd`. Même règle que `differentialCost`, modèle par modèle : un coût qui baisse garde la valeur rapportée.
 */
export function differentialCostByModel(reported: Record<string, number> | null, parentReported: Record<string, number> | null): Record<string, number> | null {
  if (reported === null) return null;
  if (parentReported === null) return { ...reported };
  return Object.fromEntries(Object.entries(reported).map(([model, cost]) => {
    const before = parentReported[model];
    return [model, before === undefined || cost < before ? cost : round(cost - before)];
  }));
}

/**
 * Coût par modèle d'une suite à partir du meta.json du parent (null : illisible). Un parent d'avant #81 a un coût mais
 * aucun coût par modèle : la différence est impossible, donc null plutôt que le cumul de la session (qui dépasserait le
 * coût propre de la suite). Parent sans coût connu : coût rapporté, comme `differentialCost`.
 */
export function continuationCostByModel(
  reported: Record<string, number> | null,
  parent: (Pick<RunMeta, 'costUsd'> & Partial<Pick<RunMeta, 'reportedCostUsd' | 'costByModel' | 'reportedCostByModel'>>) | null,
): Record<string, number> | null {
  if (reported === null) return null;
  if (parent === null) return { ...reported };
  const byModel = referenceCostByModel({ costByModel: parent.costByModel ?? null, reportedCostByModel: parent.reportedCostByModel ?? null });
  if (byModel === null) return referenceCost(parent) === null ? { ...reported } : null;
  return differentialCostByModel(reported, byModel);
}
