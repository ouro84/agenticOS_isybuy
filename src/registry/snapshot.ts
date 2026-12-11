// Instantané d'action relu (#190, ADR-0015, ADR-0019) : le worker exécute `meta.action`, relu d'un meta.json synchronisé,
// donc modifiable. Ce module le revalide une fois, juste après la lecture du meta, et rend l'action ou un problème ; ses
// validateurs par champ sont ceux du chargeur (`load.ts` ramène le nœud YAML à une valeur puis appelle le même). Le
// formatage des arguments (`claudeArgs`, `proposableToolsLine`, `runPrepare`) repasse par les mêmes contrôles : un
// appelant qui n'aurait pas revalidé ne lance rien non plus. Les messages de refus sont ceux d'avant #190, à l'octet.

import path from 'node:path';
import { MODEL_PATTERN } from '../runs/model.ts';
import { addDirProblem } from '../runs/params.ts';
import { isProposableToolName } from '../runs/proposals.ts';
import { isRecord } from '../util/guards.ts';
import {
  AGENT_PATTERN, DEVICE_PATH_PATTERN, HOOK_MODES, MCP_MODES, PREPARE_MAX_ARGS, PREPARE_MAX_SUCCESS_CODES, PREPARE_MAX_TIMEOUT_MS,
  prepareArgProblem, prepareExpectProblem, SESSION_ID_PATTERN, SETTING_SOURCES,
} from './schema.ts';
import type { Action, ClaudeSnapshot, HookMode, McpMode, SettingSource } from './schema.ts';

// --- Validateurs par champ, partagés avec le chargeur ---------------------------------------------------------------

export const isHookMode = (value: unknown): value is HookMode => typeof value === 'string' && (HOOK_MODES as readonly string[]).includes(value);
export const isMcpMode = (value: unknown): value is McpMode => typeof value === 'string' && (MCP_MODES as readonly string[]).includes(value);
export const isSettingSource = (value: unknown): value is SettingSource => typeof value === 'string' && (SETTING_SOURCES as readonly string[]).includes(value);
/** Nom de fiche d'agent (ADR-0021) : un nom en `-…` deviendrait une option de claude. */
export const isAgentName = (value: unknown): boolean => typeof value === 'string' && AGENT_PATTERN.test(value);

/** Chemin d'appareil (`\\?\`, `\\.\`) ou réseau (`\\serveur`, `//serveur`) : refusé pour une commande de préparation. */
export function isDeviceOrNetworkPath(file: string): boolean {
  return DEVICE_PATH_PATTERN.test(file) || /^[\\/]{2}/.test(file);
}

/** Commande de préparation : un script .ps1 ou un exécutable .exe (ADR-0019). */
export function isPrepareCommandExtension(file: string): boolean {
  return ['.ps1', '.exe'].includes(path.extname(file).toLowerCase());
}

/** Code de sortie d'une liste `success_codes` : entier de 0 à 255. */
export function isExitCode(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 255;
}

/** Délai de préparation : entier de 1 s à 1 h, en millisecondes. */
export function isPrepareTimeoutMs(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1_000 && value <= PREPARE_MAX_TIMEOUT_MS;
}

// --- Contrôles d'un instantané relu, un par champ ; chacun rend le problème en une ligne ou null ----------------------

/** Hooks (ADR-0058) : liste fermée ; absents, ils sont coupés, y compris pour un instantané antérieur. */
export function hooksProblem(hooks: unknown): string | null {
  return hooks !== undefined && !isHookMode(hooks) ? `mode hooks invalide : ${JSON.stringify(String(hooks).slice(0, 40))}` : null;
}

/** Modèle : un modèle en `-…` deviendrait une option de claude. Absent, nul ou vide : pas de `--model`. */
export function modelProblem(model: unknown): string | null {
  if (model === undefined || model === null || model === '') return null;
  return typeof model !== 'string' || !MODEL_PATTERN.test(model) ? `modèle invalide : ${JSON.stringify(String(model).slice(0, 80))}` : null;
}

/** Isolement (ADR-0019, ADR-0020) : liste fermée ; absent, aucun serveur MCP (défaut d'un instantané antérieur à ADR-0020). */
export function mcpProblem(mcp: unknown): string | null {
  return mcp !== undefined && !isMcpMode(mcp) ? `mode mcp invalide : ${JSON.stringify(String(mcp).slice(0, 40))}` : null;
}

/** `setting_sources` : liste non vide, sans doublon, de valeurs de la liste fermée. */
export function settingSourcesProblem(sources: unknown): string | null {
  if (sources === undefined) return null;
  if (!Array.isArray(sources) || sources.length === 0 || new Set(sources).size !== sources.length || !sources.every(isSettingSource)) {
    return `setting_sources invalide : ${JSON.stringify(sources).slice(0, 80)}`;
  }
  return null;
}

/**
 * Agent d'une suite autorisée (ADR-0024) : agent intégré de Claude Code, sans plafond d'outils. Vérifié le 23 novembre
 * 2026 : une reprise sous `--agent general-purpose` sort de la fiche de la session (2 outils avant, 731 après).
 */
export const CHIEF_AGENT = 'general-purpose';

/** Agent passé à `--agent` : celui d'une suite autorisée, sinon la fiche de l'instantané (un `agent` y est alors ignoré). */
export function snapshotAgent(action: Pick<ClaudeSnapshot, 'chief' | 'agent'>): unknown {
  return action.chief === true ? CHIEF_AGENT : action.agent;
}

/** Fiche d'agent (ADR-0021), revalidée par sa forme. */
export function agentProblem(agent: unknown): string | null {
  return agent !== undefined && !isAgentName(agent) ? `agent invalide : ${JSON.stringify(String(agent).slice(0, 80))}` : null;
}

/**
 * Reprise d'une suite : un `resume` en `--…` deviendrait une option de claude. Le test est celui d'avant #190 : une
 * valeur qui n'est pas un texte n'est pas convertie ici (voir le compte rendu de #190, écart E4).
 */
export function resumeProblem(resume: string | undefined): string | null {
  if (resume === undefined || SESSION_ID_PATTERN.test(resume)) return null;
  return `identifiant de session invalide : ${JSON.stringify(resume.slice(0, 80))}`;
}

/**
 * Dossiers en plus, un à un : un chemin non absolu, ou qui commence par `-`, deviendrait un autre dossier ou une option
 * de claude ; une racine de volume ou un chemin d'appareil (\\?\UNC\localhost\C$) ouvrirait tout un disque. Contrôles
 * d'addDirProblem sans accès disque (`() => true`) : l'existence a été vérifiée au lancement, et un dossier disparu
 * depuis fera échouer claude.
 */
export function addDirEntriesProblem(dirs: readonly unknown[]): string | null {
  for (const dir of dirs) {
    if (typeof dir !== 'string' || dir.startsWith('-')) return `dossier en plus invalide : ${JSON.stringify(String(dir).slice(0, 200))}`;
    const problem = addDirProblem(dir, () => true);
    if (problem) return `dossier en plus invalide : ${problem.slice(0, 300)}`;
  }
  return null;
}

/** `addDirs` : absent, ou une liste de dossiers valides. */
export function addDirsProblem(addDirs: unknown): string | null {
  if (addDirs === undefined) return null;
  if (!Array.isArray(addDirs)) return 'addDirs invalide dans l’instantané du run';
  return addDirEntriesProblem(addDirs);
}

/**
 * Règle d'outil passée à `--allowedTools` : chaîne non vide, qui ne commence pas par `-`, sans caractère de contrôle
 * (C0, DEL, C1) ni séparateur de ligne. Espaces, guillemets, barres inverses, parenthèses et `*` restent permis : les
 * règles réelles des manifestes en portent (`Bash(node "C:\…\*)`).
 */
export function isSafeRule(rule: unknown): rule is string {
  if (typeof rule !== 'string' || rule === '' || rule.startsWith('-')) return false;
  for (let i = 0; i < rule.length; i++) {
    const code = rule.charCodeAt(i);
    if (code < 0x20 || (code >= 0x7f && code <= 0x9f) || code === 0x2028 || code === 0x2029) return false;
  }
  return true;
}

/** Règles d'outil, une à une. */
export function toolRulesProblem(rules: readonly unknown[]): string | null {
  for (const rule of rules) {
    if (!isSafeRule(rule)) return `règle d’outil invalide : ${JSON.stringify(String(rule).slice(0, 200))}`;
  }
  return null;
}

/** `allowedTools` : une liste de règles valides (requise). */
export function allowedToolsProblem(allowedTools: unknown): string | null {
  if (!Array.isArray(allowedTools)) return 'allowedTools invalide dans l’instantané du run';
  return toolRulesProblem(allowedTools);
}

/** Outils proposables (ADR-0015) : absents, ou des noms MCP complets. */
export function proposableToolsProblem(tools: unknown): string | null {
  if (tools === undefined) return null;
  if (!Array.isArray(tools)) return 'proposableTools invalide dans l’instantané du run';
  for (const tool of tools) {
    if (typeof tool !== 'string' || !isProposableToolName(tool)) return `outil proposable invalide : ${JSON.stringify(String(tool).slice(0, 200))}`;
  }
  return null;
}

/**
 * Revalide l'étape relue d'un instantané (ADR-0019) : même forme que le chargeur l'a produite. Rend le problème en une
 * ligne, ou null. Le fichier de commande doit encore exister (contrôlé au lancement de l'étape).
 */
export function prepareProblem(step: unknown): string | null {
  if (!isRecord(step)) return 'étape de préparation illisible';
  const { command, args, timeoutMs, successCodes, expect } = step;
  if (typeof command !== 'string' || command.startsWith('-') || isDeviceOrNetworkPath(command) || !path.isAbsolute(command)) {
    return `commande de préparation invalide : ${JSON.stringify(String(command).slice(0, 200))}`;
  }
  if (!isPrepareCommandExtension(command)) return `commande de préparation non gérée : ${command}`;
  if (!Array.isArray(args) || args.length > PREPARE_MAX_ARGS) return 'arguments de préparation illisibles';
  for (const arg of args) {
    const problem = prepareArgProblem(arg);
    if (problem) return `argument de préparation refusé : ${problem}`;
  }
  if (!isPrepareTimeoutMs(timeoutMs)) return 'délai de préparation invalide';
  if (!Array.isArray(successCodes) || successCodes.length === 0 || successCodes.length > PREPARE_MAX_SUCCESS_CODES || !successCodes.every(isExitCode)) {
    return 'codes de succès de préparation invalides';
  }
  if (expect !== undefined) {
    const problem = prepareExpectProblem(expect);
    if (problem) return `fichier attendu refusé : ${problem}`;
  }
  return null;
}

/**
 * Tout ce qui, de l'instantané, passe dans la ligne de commande de claude, dans l'ordre des arguments. `shape` :
 * `strict` refuse un `addDirs` ou un `allowedTools` qui n'est pas une liste (formatage, instantané composé) ; `entries`
 * ne contrôle que leurs éléments, car la composition (`composeClaudeInput`) remplace une forme fausse par une liste
 * quand elle ajoute un dossier ou une règle : le refus de la forme reste alors au formatage, comme avant #190.
 */
export function claudeSnapshotProblem(action: ClaudeSnapshot, shape: 'strict' | 'entries' = 'strict'): string | null {
  const addDirs: unknown = action.addDirs;
  const allowedTools: unknown = action.allowedTools;
  return hooksProblem(action.hooks)
    ?? modelProblem(action.model)
    ?? mcpProblem(action.mcp)
    ?? settingSourcesProblem(action.settingSources)
    ?? agentProblem(snapshotAgent(action))
    ?? resumeProblem(action.resume)
    ?? (shape === 'strict' ? addDirsProblem(addDirs) : Array.isArray(addDirs) ? addDirEntriesProblem(addDirs) : null)
    ?? (shape === 'strict' ? allowedToolsProblem(allowedTools) : Array.isArray(allowedTools) ? toolRulesProblem(allowedTools) : null);
}

export type SnapshotRead = { ok: true; action: Action } | { ok: false; problem: string };

/**
 * Lit l'instantané d'un run, une fois, avant tout lancement : rend l'action (le même objet, rien n'est normalisé) ou le
 * problème, que le worker transforme en `LaunchError`. Run claude : l'étape de préparation (jamais dans une suite, puis
 * sa forme), les outils proposables, puis chaque champ qui passe dans la ligne de commande. Script et autres
 * runners : rendus tels quels (le worker dit lui-même qu'une action cloud-trigger ne se lance pas ; écart E2 : un
 * runner inconnu n'est pas refusé ici, comme avant #190).
 */
export function readActionSnapshot(raw: unknown, context: { hasParent: boolean }): SnapshotRead {
  if (!isRecord(raw)) return { ok: false, problem: 'instantané d’action illisible' };
  const refuse = (problem: string): SnapshotRead => ({ ok: false, problem });
  const action = raw as unknown as Action;
  // Racines d'outputs (#250, ADR-0015) : un instantané relu d'un meta.json n'en fournit jamais ; la garde d'ouverture et le
  // worker (fin de run) les lisent au registre courant. Remis à vide sur place plutôt que par copie : la lecture rend le même
  // objet (test/snapshot.test.ts l'exige) ; un instantané ancien n'a pas le champ.
  action.outputRoots = [];
  if (action.runner === 'claude') {
    const snapshot = action as ClaudeSnapshot;
    if (snapshot.prepare !== undefined) {
      // Une suite ne prépare jamais (buildContinuation retire l'étape) : un `prepare` dans l'instantané d'une suite vient
      // d'un meta.json modifié.
      if (context.hasParent) return refuse('préparation refusée : une suite ne rejoue jamais l’étape de préparation');
      const problem = prepareProblem(snapshot.prepare);
      if (problem) return refuse(problem);
    }
    // Ordre d'avant #190 : la consigne (outils proposables) était composée avant les arguments.
    const problem = proposableToolsProblem(snapshot.proposableTools) ?? claudeSnapshotProblem(snapshot, 'entries');
    if (problem) return refuse(problem);
  }
  // Écart E3 (#190, à trancher) : `command` et `args` d'un script relus sans revalidation. Leur contrôle serait ici une
  // ligne, avec un validateur à écrire sur le modèle de prepareProblem :
  // `if (action.runner === 'script') { const problem = scriptCommandProblem(action); if (problem) return refuse(problem); }`.
  return { ok: true, action };
}
