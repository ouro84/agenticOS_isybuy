// Runner claude : `claude -p` en stream-json, consigne par l'entrée standard (ADR-0005, ADR-0006).

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { isSkillMode, PROBE_FORBIDDEN_TOOLS, questionsParamOf, SUBAGENT_TOOLS, UNATTENDED_READ_ROLES } from '../registry/schema.ts';
import type { ClaudeSnapshot } from '../registry/schema.ts';
import { claudeSnapshotProblem, proposableToolsProblem, snapshotAgent } from '../registry/snapshot.ts';
import { currentConfig } from '../config.ts';
import { AGENTICOS_ROOT } from '../runs/store.ts';
import type { TranscriptEvent } from '../runs/store.ts';
import type { KillResult } from './kill.ts';
import { LaunchError, runProcess } from './process.ts';
import type { KilledBy } from './process.ts';

/** Préambule de l'OS : seule définition du format attendu des agents (ADR-0005). */
function preamblePath(env = process.env): string {
  return env.AGENTICOS_PREAMBLE ? path.resolve(env.AGENTICOS_PREAMBLE) : path.join(AGENTICOS_ROOT, 'prompts', '_statut.md');
}

/** Format du bloc `todo`, ajouté au préambule pour une action qui fournit la to-do seulement (ADR-0030). */
function todoPreamblePath(): string {
  return path.join(AGENTICOS_ROOT, 'prompts', '_todo.md');
}

/**
 * Fragment du bloc d'un rôle fourni à cache (ADR-0030, ADR-0055) : `todo`, `agenda`, `attentes`. Ajouté au préambule
 * pour une action qui fournit ce rôle seulement ; null pour tout autre rôle (la consigne reste identique à l'octet).
 */
export function providedPreamblePath(provides: unknown): string | null {
  if (provides === 'todo') return todoPreamblePath();
  if (provides === 'agenda') return path.join(AGENTICOS_ROOT, 'prompts', '_agenda.md');
  if (provides === 'attentes') return path.join(AGENTICOS_ROOT, 'prompts', '_attentes.md');
  if (provides === 'depots') return path.join(AGENTICOS_ROOT, 'prompts', '_depots.md');
  if (provides === 'releves') return path.join(AGENTICOS_ROOT, 'prompts', '_releves.md');
  return null;
}

/** Fragment du bloc `traitees`, ajouté au préambule pour une action à paramètre `questions` et pour ses suites (ADR-0031). */
function treatedPreamblePath(): string {
  return path.join(AGENTICOS_ROOT, 'prompts', '_traitees.md');
}

/** Consigne commune du mode skill, ajoutée au prompt système après le préambule (ADR-0014). */
function skillPreamblePath(env = process.env): string {
  return env.AGENTICOS_SKILL_PREAMBLE ? path.resolve(env.AGENTICOS_SKILL_PREAMBLE) : path.join(AGENTICOS_ROOT, 'prompts', '_skill.md');
}

/**
 * Le préambule passe-t-il par le prompt système ajouté ? Seulement pour un skill nommé (`skill`) : la commande
 * `/skill` ne s'étend qu'en tête de message, donc seule sur stdin. Un `skill_file` garde tout sur stdin : en prompt
 * système, le préambule ne pesait pas face à un SKILL.md de 270 lignes (run de fumée du 17 novembre 2026, INCONNU).
 */
export function usesSystemPrompt(action: Pick<ClaudeSnapshot, 'skill'>): boolean {
  return action.skill !== undefined;
}

/** Rappel final d'un run `skill_file` : le SKILL.md est long, la consigne de statut doit rester la dernière lue. */
const STATUS_REMINDER = '---\n\nRappel : ta sortie finale commence par la ligne STATUT:, seule sur la première ligne, comme défini en tête de cette consigne.';

/**
 * Ligne « Outils proposables » (ADR-0015), calculée depuis l'instantané. L'instantané est relu d'un meta.json
 * synchronisé : chaque nom repasse par `proposableToolsProblem`, un nom invalide arrête le lancement.
 */
export function proposableToolsLine(action: Pick<ClaudeSnapshot, 'proposableTools'>): string {
  const problem = proposableToolsProblem(action.proposableTools);
  if (problem) throw new LaunchError(problem);
  const tools = action.proposableTools;
  if (tools === undefined) return 'Outils proposables : aucun';
  return tools.length === 0 ? 'Outils proposables : aucun' : `Outils proposables : ${tools.join(', ')}`;
}

/**
 * Suite en mode skill : une reprise garde le prompt système du parent (run 20261123-153354, l'agent y lisait encore
 * « aucun »). La ligne à jour des outils proposables passe donc aussi en tête de stdin, suivie de cette note.
 */
export const SUITE_NOTE = 'Cette liste vaut pour cette suite et remplace celle du début de la session.';

/** Ligne finale de la consigne d'un run préparé (ADR-0019) : générique, le fournisseur dit dans son préambule quoi en faire. */
function preparedDirLine(dir: string): string {
  return `Dossier préparé : ${dir}`;
}

/** Voie par laquelle claude a été trouvé : surcharge des tests, configuration, dossier npm global, installateur natif ou PATH. */
type ClaudeRoute = 'env' | 'config' | 'npm' | 'natif' | 'path';

/** Résultat de la recherche : `tried` liste les voies essayées, jamais la valeur de PATH. */
export interface ClaudeLookup {
  path: string | null;
  via: ClaudeRoute | null;
  tried: ClaudeRoute[];
}

const ROUTE_LABELS: Record<ClaudeRoute, string> = {
  env: 'variable AGENTICOS_CLAUDE',
  config: 'claudePath de la configuration',
  npm: 'dossier npm global',
  natif: 'installateur natif (.local\\bin)',
  path: 'PATH',
};

/** Voies essayées, en français, pour un message d'erreur. */
export function describeRoutes(tried: ClaudeRoute[]): string {
  return tried.map((route) => ROUTE_LABELS[route]).join(', ');
}

/**
 * Cherche claude.exe, dans l'ordre : AGENTICOS_CLAUDE (surcharge des tests : définie et introuvable, on ne cherche pas
 * ailleurs), `claudePath` de la configuration (ADR-0026 ; absent du disque, on continue), dossier npm global,
 * installateur natif (`%USERPROFILE%\.local\bin\claude.exe`, page « Advanced setup » de
 * code.claude.com/docs/en/setup), puis chaque dossier de PATH. Jamais claude.cmd ni claude.ps1 : un batch demande un
 * shell et le runner lance le binaire sans shell. Les dossiers WindowsApps (alias d'exécution, inutilisables depuis une
 * tâche planifiée) et les entrées de PATH vides ou relatives sont ignorés. Pure : système de fichiers, environnement et
 * chemin configuré injectables.
 */
export function findClaude(
  env: NodeJS.ProcessEnv = process.env, exists: (file: string) => boolean = existsSync,
  configured: string | null = currentConfig().values.claudePath,
): ClaudeLookup {
  const tried: ClaudeRoute[] = [];
  const found = (file: string, via: ClaudeRoute): ClaudeLookup => ({ path: file, via, tried });
  if (env.AGENTICOS_CLAUDE) {
    tried.push('env');
    return exists(env.AGENTICOS_CLAUDE) ? found(env.AGENTICOS_CLAUDE, 'env') : { path: null, via: null, tried };
  }
  if (configured !== null) {
    tried.push('config');
    if (exists(configured)) return found(configured, 'config');
  }
  tried.push('npm');
  if (env.APPDATA) {
    const npm = path.join(env.APPDATA, 'npm', 'node_modules', '@anthropic-ai', 'claude-code', 'bin', 'claude.exe');
    if (exists(npm)) return found(npm, 'npm');
  }
  tried.push('natif');
  if (env.USERPROFILE) {
    const native = path.join(env.USERPROFILE, '.local', 'bin', 'claude.exe');
    if (exists(native)) return found(native, 'natif');
  }
  tried.push('path');
  for (const dir of (env.PATH ?? env.Path ?? '').split(path.delimiter)) {
    if (!dir || !path.isAbsolute(dir) || /(^|[\\/])WindowsApps([\\/]|$)/i.test(dir)) continue;
    const candidate = path.join(dir, 'claude.exe');
    if (exists(candidate)) return found(candidate, 'path');
  }
  return { path: null, via: null, tried };
}

/**
 * claude.exe par chemin absolu (voir findClaude) : une tâche planifiée n'a pas le PATH interactif.
 * Un chemin en .js / .mjs est lancé par node (faux claude des tests).
 */
export function claudeCommand(env: NodeJS.ProcessEnv = process.env, exists: (file: string) => boolean = existsSync): { command: string; prefix: string[] } {
  const lookup = findClaude(env, exists);
  if (lookup.path === null) {
    if (env.AGENTICOS_CLAUDE) throw new LaunchError(`claude introuvable : ${env.AGENTICOS_CLAUDE}`);
    throw new LaunchError(`claude introuvable, cherché dans : ${describeRoutes(lookup.tried)}`);
  }
  if (/\.(m?js)$/i.test(lookup.path)) return { command: process.execPath, prefix: [lookup.path] };
  return { command: lookup.path, prefix: [] };
}

/**
 * Environnement de claude (ADR-0020), copie de `base` :
 * - sans `mcp: claudeai`, aucun connecteur claude.ai (`ENABLE_CLAUDEAI_MCP_SERVERS=false`, avec `--strict-mcp-config`) ;
 * - avec `mcp: claudeai`, `CLAUDE_CODE_OAUTH_TOKEN` est retiré. Ce jeton longue durée (`claude setup-token`, posé
 *   dans les variables utilisateur pour les routines d'AgentPO) ne porte ni les connecteurs ni les plugins du
 *   compte : vu le 20 novembre 2026, 1 serveur MCP au lieu de 44. Claude prend alors le login de `~\.claude`.
 * - un outil Artifact déclaré dans `allowedTools` (nom exact) pose `CLAUDE_CODE_ARTIFACT=1`. En `claude -p`, ces
 *   outils sont coupés par défaut (« sdk_default_off », vu dans claude 2.1.318 le 20 novembre 2026) :
 *   `--allowedTools` autorise un outil, il ne l'allume pas. brief-etat en PANNE « ArtifactData introuvable » depuis
 *   le 9 novembre 2026, alors que le run du 15 octobre (claude 2.1.278) l'avait.
 */
export function claudeEnv(action: Pick<ClaudeSnapshot, 'mcp' | 'allowedTools'>, base: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const env = { ...base };
  if (action.mcp === 'claudeai') delete env.CLAUDE_CODE_OAUTH_TOKEN;
  else env.ENABLE_CLAUDEAI_MCP_SERVERS = 'false';
  const declared: unknown = action.allowedTools;
  if (Array.isArray(declared) && declared.some((tool) => ARTIFACT_TOOLS.includes(tool))) env.CLAUDE_CODE_ARTIFACT = '1';
  return env;
}

/** Réglages ajoutés d'un run sans hooks (ADR-0058). */
const NO_HOOKS_SETTINGS = '{"disableAllHooks":true}';

/** Journal de débogage de claude dans le dossier d'un run (#85, `claudeDebugLog`). */
export const CLAUDE_DEBUG_FILE = 'claude-debug.log';

/**
 * Journal de débogage passé à `--debug-file` (#85) : chemin absolu, qui ne commence pas par `-` (ce serait une option)
 * et sans caractère de contrôle. Le runner comme la sonde du login le vérifient avant tout lancement.
 */
export function isDebugFileArg(file: string): boolean {
  return path.isAbsolute(file) && !file.startsWith('-') && !/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(file);
}

/** Outils du compte claude.ai que claude n'expose en `-p` que sur `CLAUDE_CODE_ARTIFACT=1`. */
const ARTIFACT_TOOLS: readonly unknown[] = ['Artifact', 'ArtifactData', 'ArtifactComments'];

/**
 * Arguments de claude : rien d'autre que le format, le modèle, l'isolement (ADR-0019), la reprise d'une suite, le
 * prompt système du mode skill, les dossiers en plus et les outils déclarés de l'action. Ordre fixe : `-p
 * --output-format stream-json --verbose [--settings {"disableAllHooks":true}] [--debug-file f] [--model m] [--strict-mcp-config] [--setting-sources s1,s2]
 * [--agent a] [--disallowedTools Agent Task | outils interdits d'une sonde] [--resume <sid> --fork-session] [--append-system-prompt-file f] [--add-dir d1 d2 …] [--allowedTools …]`. Jamais d'option de permission (ADR-0006, ADR-0012). `systemPromptFile` : fichier du prompt
 * système ajouté, requis pour un skill nommé et ignoré sinon (`skill_file` et mode classique). `debugFile` : journal de
 * débogage de claude (#85), calculé par le worker depuis l'identifiant du run, jamais lu dans l'instantané.
 * L'instantané est relu d'un meta.json synchronisé (ADR-0015) : le worker l'a revalidé par `readActionSnapshot`, et
 * l'instantané composé (dossiers et règles ajoutés) repasse ici par les mêmes contrôles (`claudeSnapshotProblem`) avant
 * d'être formaté ; un refus lève `LaunchError`.
 */
export function claudeArgs(action: ClaudeSnapshot, systemPromptFile?: string, debugFile?: string): string[] {
  const problem = claudeSnapshotProblem(action);
  if (problem) throw new LaunchError(problem);
  const args = ['-p', '--output-format', 'stream-json', '--verbose'];
  // Hooks (ADR-0058) : coupés sauf `hooks: keep`, y compris pour un instantané antérieur ; la chaîne passée à
  // `--settings` est une constante du code, jamais une valeur relue.
  if (action.hooks !== 'keep') args.push('--settings', NO_HOOKS_SETTINGS);
  if (debugFile !== undefined) {
    if (!isDebugFileArg(debugFile)) throw new LaunchError(`journal de débogage invalide : ${JSON.stringify(debugFile.slice(0, 200))}`);
    args.push('--debug-file', debugFile);
  }
  const model: unknown = action.model;
  if (model !== undefined && model !== null && model !== '') args.push('--model', model as string);
  // Isolement (ADR-0019, ADR-0020) : sans `mcp: claudeai`, aucun serveur MCP, y compris pour un instantané antérieur à ADR-0020.
  if (action.mcp !== 'claudeai') args.push('--strict-mcp-config');
  if (action.settingSources !== undefined) args.push('--setting-sources', action.settingSources.join(','));
  // Fiche d'agent (ADR-0021). Sans Agent ni Task dans les outils déclarés, ils sont interdits : un sous-agent ne garde
  // pas le plafond d'outils de la fiche. Suite autorisée (ADR-0024) : une reprise restaure la fiche de la session même
  // sans `--agent` (run 20261123-160759 : outils de la fiche Refinement, Atlassian absent). L'agent intégré
  // `general-purpose` la remplace ; un `agent` de l'instantané n'y est jamais repris.
  const agent = snapshotAgent(action) as string | undefined;
  if (agent !== undefined) args.push('--agent', agent);
  // Fiche ou suite autorisée : un sous-agent garderait tous les outils de la session.
  const declared: unknown[] = action.allowedTools;
  const disallowed: string[] = [];
  if (agent !== undefined && !SUBAGENT_TOOLS.some((tool) => declared.includes(tool))) disallowed.push(...SUBAGENT_TOOLS);
  // Sonde (ADR-0054, complément de D322) : elle lit du texte externe sans personne devant. Les règles `allow` héritées
  // des réglages du poste ou du projet (jokers `scripts/*`…) lui ouvriraient Bash et l'écriture ; une interdiction
  // l'emporte sur elles. Seuls restent les outils que la sonde déclare elle-même. Les lectures de l'écran « Aujourd'hui »
  // (agenda, attentes : ADR-0055) sont dans le même cas : l'OS les lance seul sur du texte externe.
  const unattendedRead = (UNATTENDED_READ_ROLES as readonly unknown[]).includes(action.provides);
  if ((Array.isArray(action.declenche) && action.declenche.length > 0) || unattendedRead) {
    for (const tool of PROBE_FORBIDDEN_TOOLS) {
      if (disallowed.includes(tool) || declared.some((rule) => rule === tool || (typeof rule === 'string' && rule.startsWith(`${tool}(`)))) continue;
      disallowed.push(tool);
    }
  }
  if (disallowed.length > 0) args.push('--disallowedTools', ...disallowed);
  if (action.resume !== undefined) args.push('--resume', action.resume, '--fork-session');
  if (usesSystemPrompt(action)) {
    if (systemPromptFile === undefined) throw new LaunchError('mode skill : fichier du prompt système non fourni');
    if (!path.isAbsolute(systemPromptFile) || systemPromptFile.startsWith('-')) {
      throw new LaunchError(`fichier du prompt système invalide : ${JSON.stringify(systemPromptFile.slice(0, 200))}`);
    }
    args.push('--append-system-prompt-file', systemPromptFile);
  }
  if (action.addDirs !== undefined && action.addDirs.length > 0) args.push('--add-dir', ...action.addDirs);
  if (action.allowedTools.length > 0) args.push('--allowedTools', ...action.allowedTools);
  return args;
}

/** Consigne commune du mode skill, lue ; LaunchError si elle manque. */
function readSkillPreamble(env: NodeJS.ProcessEnv): string {
  const skillPreamble = skillPreamblePath(env);
  if (!existsSync(skillPreamble)) throw new LaunchError(`consigne commune du mode skill introuvable : ${skillPreamble}`);
  return readFileSync(skillPreamble, 'utf8').trimEnd();
}

/**
 * Prompt système ajouté d'un skill nommé : préambule de l'OS (seule définition du format, ADR-0005), ligne des
 * outils proposables, consigne commune du mode skill, séparés par une ligne vide. Écrit dans le dossier du run : le
 * fichier doit exister quand claude démarre.
 */
function writeSystemPrompt(file: string, content: string): void {
  try {
    writeFileSync(file, content, 'utf8');
  } catch (error) {
    throw new LaunchError(`écriture du prompt système impossible : ${(error as Error).message}`);
  }
}

interface ClaudeResultEvent {
  type: 'result';
  subtype?: string;
  is_error?: boolean;
  result?: string;
  session_id?: string;
  total_cost_usd?: number;
  permission_denials?: unknown[];
  /** Messages d'erreur d'un result en échec (ex. « No conversation found with session ID: … » d'une reprise). */
  errors?: unknown[];
  /** Usage par modèle, sous-agents compris : `{ "<modèle>": { costUSD, … } }` ; lu par `modelCosts` (ADR-0042). */
  modelUsage?: unknown;
}

export interface ClaudeRun {
  exitCode: number | null;
  timedOut: boolean;
  /** Arrêté par l'abandon (Stop) avant d'être sorti de lui-même : pas de result attendu. */
  stopped: boolean;
  /** Pas d'exit 10 s après le kill. */
  unresponsive: boolean;
  /** false : Stop arrivé avant le spawn, claude n'a jamais été lancé. */
  launched: boolean;
  result: ClaudeResultEvent | null;
  /** Dernier texte de l'agent (événement assistant), pour le CR d'un run arrêté. */
  lastMessage: string | null;
  stderrTail: string[];
}

const STDERR_TAIL = 50;

/** Texte d'un événement assistant (blocs text joints), ou null s'il n'en porte pas. */
function assistantText(event: unknown): string | null {
  const content = (event as { message?: { content?: unknown } }).message?.content;
  if (!Array.isArray(content)) return null;
  const text = content
    .filter((block): block is { type: 'text'; text: string } => block?.type === 'text' && typeof block.text === 'string')
    .map((block) => block.text)
    .join('\n')
    .trim();
  return text === '' ? null : text;
}

export async function runClaude(
  action: ClaudeSnapshot,
  options: {
    onSpawn: (pid: number) => void;
    onEvent: (event: TranscriptEvent) => void;
    /** `system/init` : id de session et modèle de la session principale, tel que claude le donne (non validé). */
    onSession: (sessionId: string, model?: unknown) => void;
    env?: NodeJS.ProcessEnv;
    signal?: AbortSignal;
    onKill?: (result: KillResult, by: KilledBy) => void;
    /** Où écrire le prompt système ajouté d'un run en mode skill (dossier du run) ; inutilisé hors de ce mode. */
    systemPromptFile?: string;
    /**
     * Dossier préparé (ADR-0019), calculé par le worker depuis l'identifiant du run : ajouté aux `--add-dir` et cité
     * par une ligne finale de la consigne. Jamais lu dans l'instantané.
     */
    preparedDir?: string;
    /**
     * Contexte du sujet (ADR-0044), calculé par le worker depuis le `subjectId` du run et la configuration : bloc de texte
     * ajouté en fin de consigne, dossier des pièces ajouté aux `--add-dir` (null : bloc seul). Jamais lu dans l'instantané.
     */
    subjectContext?: { addDir: string | null; block: string };
    /**
     * Sujets actifs (ADR-0053), calculés par le worker pour une action à `contexte_sujets: actifs` : bloc de texte ajouté en
     * fin de consigne, après le bloc des pièces d'un sujet. Aucun dossier. Jamais lu dans l'instantané.
     */
    activeSubjects?: { block: string };
    /**
     * Corrections réinjectées (ADR-0046), relues par le worker dans le dossier du run : ligne fixe ajoutée après le bloc
     * des pièces, dossier `corrections/` ajouté aux `--add-dir`. Jamais lu dans l'instantané.
     */
    corrections?: { addDir: string; line: string };
    /** Rapatriement cloud (ADR-0056) : voir ClaudeInputParts.depots. */
    depots?: { outDir: string; page: string };
    /** Journal de débogage de claude (#85), dans le dossier du run ; absent : pas de `--debug-file`. */
    debugFile?: string;
  },
): Promise<ClaudeRun> {
  const env = claudeEnv(action, { ...process.env, ...options.env });
  const composed = composeClaudeInput(action, { ...options, env });
  action = composed.action;
  if (composed.systemPrompt !== null) writeSystemPrompt(options.systemPromptFile!, composed.systemPrompt);
  const stdin = composed.stdin;
  const { command, prefix } = claudeCommand(env);
  const args = claudeArgs(action, composed.systemPrompt !== null ? options.systemPromptFile : undefined, options.debugFile);

  let result: ClaudeResultEvent | null = null;
  let lastMessage: string | null = null;
  const stderrTail: string[] = [];
  const outcome = await runProcess({
    command, args: [...prefix, ...args], env, cwd: action.cwd, timeoutMs: action.timeoutMs, stdin,
    signal: options.signal, onKill: options.onKill,
    onSpawn: options.onSpawn,
    onStdoutLine: (line) => {
      if (!line.trim()) return;
      let event: { type?: string; subtype?: string; session_id?: string; model?: unknown };
      try {
        event = JSON.parse(line);
      } catch {
        options.onEvent({ stream: 'stdout', line });
        return;
      }
      options.onEvent({ stream: 'claude', event });
      if (event.type === 'system' && event.subtype === 'init' && event.session_id) options.onSession(event.session_id, event.model);
      if (event.type === 'result') result = event as ClaudeResultEvent;
      if (event.type === 'assistant') lastMessage = assistantText(event) ?? lastMessage;
    },
    onStderrLine: (line) => {
      stderrTail.push(line);
      if (stderrTail.length > STDERR_TAIL) stderrTail.shift();
      options.onEvent({ stream: 'stderr', line });
    },
    onStdinError: (error) => options.onEvent({ stream: 'system', line: `écriture de la consigne interrompue : ${error.message}` }),
  });
  return { ...outcome, result, stderrTail, lastMessage };
}

/** Blocs calculés par le worker et ajoutés à la consigne (voir les options de runClaude). */
interface ClaudeInputParts {
  env: NodeJS.ProcessEnv;
  preparedDir?: string;
  subjectContext?: { addDir: string | null; block: string };
  activeSubjects?: { block: string };
  corrections?: { addDir: string; line: string };
  /**
   * Rapatriement cloud (ADR-0056) : dossier `out_dir` (le dossier du run, calculé par le worker depuis son id) et page de
   * dépôt (configuration). L'écriture n'est ouverte qu'au sous-dossier `depots/`, où `ArtifactData list` enregistre la
   * collection ; jamais lu dans l'instantané.
   */
  depots?: { outDir: string; page: string };
}

/** Règle d'écriture du seul dossier `<outDir>/depots/` : chemin absolu au format des règles (`//c/…`, ADR-0056). */
export function depotsEditRule(outDir: string): string {
  const posix = path.resolve(outDir, DEPOTS_SUBDIR).replace(/\\/g, '/').replace(/^([A-Za-z]):/, (_, drive: string) => `/${drive.toLowerCase()}`);
  return `Edit(/${posix}/**)`;
}

/** Sous-dossier du run où `ArtifactData list` enregistre la collection `depots` (même nom que DEPOTS_DIR de src/cloud/depot.ts). */
const DEPOTS_SUBDIR = 'depots';

/** Ligne finale de la consigne du rapatriement : page et dossier, valeurs de l'OS seulement. */
function depotsLine(outDir: string, page: string): string {
  return `Page de dépôt : ${page}\nDossier out_dir : ${outDir}`;
}

/**
 * Compose ce que claude reçoit (ADR-0005, ADR-0045) : l'instantané complété (dossiers en plus), l'entrée standard et le
 * prompt système ajouté d'un skill nommé (null hors de ce mode). Lit le préambule et les fragments ; n'écrit rien.
 * Seul code de composition : `runClaude` et le paquet cloud (ADR-0056) l'appellent, la consigne envoyée au cloud est
 * donc celle d'un run local, à l'octet.
 */
export function composeClaudeInput(action: ClaudeSnapshot, options: ClaudeInputParts): { action: ClaudeSnapshot; stdin: string; systemPrompt: string | null } {
  const env = options.env;
  const preamble = preamblePath(env);
  if (!existsSync(preamble)) throw new LaunchError(`préambule introuvable : ${preamble}`);
  if (action.prompt === undefined) throw new LaunchError('consigne absente de l’instantané du run');
  let prompt = action.prompt;
  if (options.preparedDir !== undefined) {
    // Ligne finale de l'OS et dossier en plus ; avant le rappel final d'un skill_file, qui reste la dernière ligne.
    if (action.skill !== undefined) throw new LaunchError('préparation interdite avec skill');
    prompt = `${prompt.trimEnd()}\n\n${preparedDirLine(options.preparedDir)}`;
    action = { ...action, prompt, addDirs: [...(Array.isArray(action.addDirs) ? action.addDirs : []), options.preparedDir] };
  }
  // Skill nommé (ADR-0045) : une commande `/skill` ne s'étend qu'en tête de message ; le bloc des pièces va donc en fin du prompt
  // système ajouté et stdin reste la commande seule. Sinon : bloc en fin de consigne (avant le rappel final d'un skill_file).
  const systemPrompt = usesSystemPrompt(action);
  let systemTail = '\n';
  if (options.subjectContext !== undefined) {
    // Le dossier suit les addDirs de l'action et le dossier préparé ; revalidé comme tout dossier par claudeArgs.
    if (systemPrompt) systemTail = `\n\n${options.subjectContext.block}`;
    else prompt = `${prompt.trimEnd()}\n\n${options.subjectContext.block}`;
    action = {
      ...action, prompt,
      ...(options.subjectContext.addDir !== null && { addDirs: [...(Array.isArray(action.addDirs) ? action.addDirs : []), options.subjectContext.addDir] }),
    };
  }
  // Sujets actifs (ADR-0053) : même endroit et même discipline que le bloc des pièces, juste après lui.
  if (options.activeSubjects !== undefined) {
    if (systemPrompt) systemTail = `${systemTail === '\n' ? '' : systemTail}\n\n${options.activeSubjects.block}`;
    else prompt = `${prompt.trimEnd()}\n\n${options.activeSubjects.block}`;
    action = { ...action, prompt };
  }
  // Corrections réinjectées (ADR-0046) : ligne fixe de l'OS (chemin et deux nombres, aucun texte du fichier), au même
  // endroit que le bloc des pièces et après lui ; dossier du fichier en dernier --add-dir, revalidé par claudeArgs.
  if (options.corrections !== undefined) {
    if (systemPrompt) systemTail = `${systemTail === '\n' ? '' : systemTail}\n\n${options.corrections.line}`;
    else prompt = `${prompt.trimEnd()}\n\n${options.corrections.line}`;
    action = { ...action, prompt, addDirs: [...(Array.isArray(action.addDirs) ? action.addDirs : []), options.corrections.addDir] };
  }
  // Rapatriement cloud (ADR-0056) : ligne finale, dossier `depots/` en --add-dir et règle d'écriture bornée à lui seul.
  if (options.depots !== undefined) {
    if (systemPrompt || isSkillMode(action)) throw new LaunchError('rapatriement cloud : consigne en ligne seulement');
    prompt = `${prompt.trimEnd()}\n\n${depotsLine(options.depots.outDir, options.depots.page)}`;
    action = {
      ...action, prompt,
      addDirs: [...(Array.isArray(action.addDirs) ? action.addDirs : []), path.join(options.depots.outDir, DEPOTS_SUBDIR)],
      allowedTools: [...(Array.isArray(action.allowedTools) ? action.allowedTools : []), depotsEditRule(options.depots.outDir)],
    };
  }
  // Skill nommé : une commande `/skill` ne s'étend qu'en tête de message. Le préambule passe donc par le prompt
  // système ajouté, et l'entrée standard ne porte que la consigne. `skill_file` : tout sur stdin (préambule, outils
  // proposables, consigne commune, SKILL.md, rappel final) ; un préambule en prompt système n'y tenait pas (voir
  // usesSystemPrompt). Mode classique : préambule et outils proposables en tête de stdin.
  // Fragment du bloc d'un rôle à cache (ADR-0030, ADR-0055) : `todo`, `agenda`, `attentes` seulement ; sinon la consigne
  // reste identique à l'octet. Message de la to-do inchangé.
  let todoPart = '';
  const providedFile = providedPreamblePath(action.provides);
  if (providedFile !== null) {
    const what = action.provides === 'todo' ? 'de la to-do' : `du rôle ${String(action.provides)}`;
    if (!existsSync(providedFile)) throw new LaunchError(`fragment ${what} introuvable : ${providedFile}`);
    todoPart = `\n\n${readFileSync(providedFile, 'utf8').trimEnd()}`;
  }
  // Fragment du bloc `traitees` (ADR-0031) : l'instantané déclare un paramètre `questions` (la cible, et sa suite, qui
  // garde les déclarations) ; sinon la consigne et le prompt système restent identiques à l'octet.
  let treatedPart = '';
  if (Array.isArray(action.params) && questionsParamOf(action) !== null) {
    const treatedFile = treatedPreamblePath();
    if (!existsSync(treatedFile)) throw new LaunchError(`fragment des questions traitées introuvable : ${treatedFile}`);
    treatedPart = `\n\n${readFileSync(treatedFile, 'utf8').trimEnd()}`;
  }
  const head = `${readFileSync(preamble, 'utf8').trimEnd()}${todoPart}${treatedPart}\n\n${proposableToolsLine(action)}`;
  if (systemPrompt) {
    const stdin = action.resume !== undefined ? `${proposableToolsLine(action)}\n${SUITE_NOTE}\n\n${prompt}` : prompt;
    return { action, stdin, systemPrompt: `${head}\n\n${readSkillPreamble(env)}${systemTail}` };
  }
  if (isSkillMode(action)) return { action, stdin: `${head}\n\n${readSkillPreamble(env)}\n\n${prompt.trimEnd()}\n\n${STATUS_REMINDER}`, systemPrompt: null };
  return { action, stdin: `${head}\n\n${prompt}`, systemPrompt: null };
}
