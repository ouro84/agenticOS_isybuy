// Chargement du registre des actions : actions.yaml racine et manifestes inclus.
// Ne lève jamais d'exception : un manifeste fautif n'invalide que ses propres actions (R4).
// Chaque fichier lu ou référencé (manifestes, prompt_file, command) est signé par un stat AVANT sa lecture : le serveur
// relit le registre quand une signature change (ADR-0013). stat et lecture sont injectables (tests : EBUSY).

import { readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { LineCounter, isMap, isScalar, isSeq, parseDocument } from 'yaml';
import type { Pair, YAMLMap } from 'yaml';
import { isProposableToolName } from '../runs/proposals.ts';
import { runsDir, stateDir } from '../runs/store.ts';
import { readSuggestion } from '../suggestions/manifest.ts';
import { isInside } from '../paths.ts';
import { isOsProvider, OS_PROVIDER } from './provider.ts';
import { cloudProblem } from '../cloud/eligibility.ts';
import { CORRECTIONS_BOUNDS, CORRECTIONS_DEFAULTS, type CorrectionsRule } from '../quality/corrections.ts';
import { DEFAULT_TIMEOUT_MS, parseDuration } from './duration.ts';
import { readJourneys, resolveJourneys } from './journeys.ts';
import { loadFederation } from '../federation/federate.ts';
import type { FederationInput, ManifestProbe } from '../federation/federate.ts';
import { MAX_PROVIDER_SUMMARY_ACTIONS } from '../contract/providers.ts';
import type { ProviderStatus } from '../contract/providers.ts';
import { providerDir } from '../federation/discover.ts';
import { applyStationValues, hasStationReference, readStationDeclarations, STATION_PROVIDER_DIR } from './station-values.ts';
import type { OsDirs, StationConfig, StationDeclaration, StationEnv, StationOmission, StationScope } from './station-values.ts';
import {
  isAgentName, isDeviceOrNetworkPath, isExitCode, isHookMode, isMcpMode, isPrepareCommandExtension, isPrepareTimeoutMs, isSettingSource,
} from './snapshot.ts';
import {
  CLI_FLAG_NAMES,
  DETAILS_KEYS,
  DEVICE_PATH_PATTERN,
  ID_PATTERN,
  MAX_PARAM_PATTERN_LENGTH,
  MAX_PROPOSABLE_TOOLS,
  MAX_SCHEDULE_LENGTH,
  MAX_TRIGGER_RULES,
  HOOK_MODES,
  MCP_MODES,
  PARAM_NAME_PATTERN,
  PARAM_SUBJECT_SOURCES,
  PARAM_TYPES,
  PLACEHOLDER_PATTERN,
  PREPARE_DEFAULT_TIMEOUT_MS,
  PREPARE_MAX_ARGS,
  PREPARE_MAX_SUCCESS_CODES,
  PROVIDES_KINDS,
  questionsParamOf,
  RESERVED_PARAMS,
  RUNNERS,
  SETTING_SOURCES,
  SKILL_NAME_PATTERN,
  TRIGGER_EVENT_PATTERN,
  TRIGGER_SOURCE_PATTERN,
  UNATTENDED_READ_ROLES,
  descriptionProblem,
  paramPatternRegExp,
  prepareArgProblem,
  prepareExpectProblem,
  triggerTemplateProblem,
} from './schema.ts';
import type {
  Action,
  ActionDetails,
  ActionParam,
  DriftConfig,
  Journey,
  FileSignature,
  HookMode,
  McpMode,
  PrepareStep,
  ProvidesKind,
  PromptRef,
  SettingSource,
  WatchedFile,
  ParamSubjectSource,
  ParamType,
  Registry,
  RegistryIssue,
  RunnerKind,
  SourceLocation,
  StationOmitted,
  TriggerRule,
} from './schema.ts';

const MANIFEST_KEYS = new Set(['provider', 'include', 'actions', 'drift', 'parcours', 'poste']);
const DRIFT_KEYS = new Set(['dir', 'glob', 'ignore']);

/** Stat d'un fichier, au format bigint (ino exact) ; injectable. */
export type RegistryStat = (file: string) => { isFile(): boolean; mtimeMs: bigint | number; size: bigint | number; ino: bigint | number };
export interface LoadOptions {
  stat?: RegistryStat;
  read?: (file: string) => string;
  now?: () => number;
  /** Fournisseurs du poste (#11) : chargés après le manifeste racine. Absent : registre isolé, comme avant. */
  federation?: FederationInput;
  /**
   * Valeurs de poste réglées dans `config.yaml` (#221, ADR-0065). Absent : aucune valeur réglée (registre isolé, tests) ;
   * les défauts des manifestes valent toujours.
   */
  poste?: StationConfig;
  /** Développement des défauts `%USERPROFILE%` et `%LOCALAPPDATA%` (tests) ; défaut : profil et variables du process. */
  stationEnv?: StationEnv;
  /**
   * Dossiers des runs et des sujets de l'OS, offerts aux manifestes en `{{os.runs}}` et `{{os.sujets}}` (#51, ADR-0066,
   * D491). Absent (registre isolé, tests) : toute référence `{{os.…}}` est refusée.
   */
  osDirs?: OsDirs;
}

/** Genre réel d'un chemin de valeur de poste (la signature ne distingue pas un dossier d'un appareil). */
function pathKind(file: string): 'dossier' | 'fichier' | 'autre' | 'absent' {
  try {
    const stats = statSync(file);
    return stats.isDirectory() ? 'dossier' : stats.isFile() ? 'fichier' : 'autre';
  } catch {
    return 'absent';
  }
}

/** Profil et plateforme du process, pour les défauts des valeurs de poste. */
function processStationEnv(): StationEnv {
  const home = homedir();
  return { home, localAppData: process.env.LOCALAPPDATA || path.join(home, 'AppData', 'Local'), platform: process.platform };
}

const defaultStat: RegistryStat = (file) => statSync(file, { bigint: true });

/** Signature d'un fichier : jamais d'exception ; un dossier compte comme « pas un fichier » (EISDIR). */
export function fileSignature(file: string, stat: RegistryStat = defaultStat): FileSignature {
  try {
    const stats = stat(file);
    if (!stats.isFile()) return { state: 'error', code: 'EISDIR' };
    return { state: 'file', mtimeMs: Number(stats.mtimeMs), size: Number(stats.size), ino: String(stats.ino) };
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code ?? 'ERREUR';
    return code === 'ENOENT' || code === 'ENOTDIR' ? { state: 'absent' } : { state: 'error', code };
  }
}
const COMMON_KEYS = [
  'id', 'label', 'runner', 'cwd', 'params', 'timeout',
  'allowedTools', 'outputs', 'model', 'gain_minutes', 'url', 'schedule', 'description', 'details', 'state_of', 'fournit', 'echeance',
  'suggestion',
];
const RUNNER_KEYS: Record<RunnerKind, string[]> = {
  claude: ['prompt', 'prompt_file', 'skill', 'skill_file', 'skill_args', 'add_dirs', 'proposable_tools', 'prepare', 'mcp', 'hooks', 'setting_sources', 'agent', 'contexte_sujet', 'contexte_sujets', 'corrections', 'declenche', 'cloud'],
  script: ['command', 'args'],
  'cloud-trigger': ['trigger_id'],
};
/** Sources de consigne d'une action claude : exactement une (les deux dernières = mode skill). */
const PROMPT_SOURCES = ['prompt', 'prompt_file', 'skill', 'skill_file'] as const;
const PARAM_KEYS = new Set(['name', 'type', 'required', 'default', 'pattern', 'from_subject']);
/** Entrée d'`add_dirs` faite d'un seul placeholder : `{{param}}`. */
const SOLE_PLACEHOLDER = /^\{\{\s*([A-Za-z_][A-Za-z0-9_]*)\s*\}\}$/;

interface Context {
  actions: Action[];
  /** Parcours lus, avant les vérifications croisées (ADR-0029). */
  journeys: Journey[];
  errors: RegistryIssue[];
  warnings: RegistryIssue[];
  /** Première déclaration de chaque id, pour signaler les doublons. */
  declared: Map<string, SourceLocation>;
  /** Action qui fournit chaque rôle (`fournit`, ADR-0030) : une seule par rôle. */
  providers: Map<string, { id: string; source: SourceLocation }>;
  /** Tables `declenche` lues, vérifiées contre le registre entier une fois tout chargé (ADR-0052). */
  triggerRefs: { id: string; rules: TriggerRule[]; lines: number[]; at: RegistryIssue; promptRefs: PromptRef[] }[];
  /** Cibles de `state_of`, vérifiées une fois tout le registre chargé (la cible peut venir d'un autre manifeste). */
  stateRefs: { id: string; target: string; at: RegistryIssue }[];
  /** Fichiers surveillés, par identité (casse ignorée sous Windows) : première signature prise. */
  files: Map<string, WatchedFile>;
  promptRefs: PromptRef[];
  rootBroken: boolean;
  drift: DriftConfig[];
  fileErrors: number;
  /** Nom du fournisseur du dernier manifeste chargé hors include : la lecture jetable d'un fournisseur le relève (#11). */
  manifestProvider?: string;
  stat: RegistryStat;
  read: (file: string) => string;
  /** Valeurs de poste réglées et environnement des défauts (#221). */
  station: { config: StationConfig | undefined; env: StationEnv; os: OsDirs | undefined };
  /** Valeurs déclarées par fournisseur, manifestes chargés hors include : pour signaler une valeur orpheline (D444). */
  stationDeclared: Map<string, Set<string>>;
  /** Fournisseurs dont le bloc `poste:` est refusé en entier : la faute est au manifeste, pas d'orpheline en plus. */
  stationBroken: Set<string>;
}

function newContext(stat: RegistryStat, read: (file: string) => string, station: Context['station']): Context {
  return {
    actions: [], journeys: [], errors: [], warnings: [], declared: new Map(), providers: new Map(), triggerRefs: [], stateRefs: [],
    files: new Map(), promptRefs: [], drift: [], fileErrors: 0, rootBroken: false, stat, read, station, stationDeclared: new Map(),
    stationBroken: new Set(),
  };
}

/** Signe un fichier (une fois par chargement) avant toute lecture ; rend sa signature. */
function watch(ctx: Context, file: string): FileSignature {
  const key = identity(file);
  const known = ctx.files.get(key);
  if (known) return known.signature;
  const signature = fileSignature(file, ctx.stat);
  ctx.files.set(key, { path: file, signature });
  return signature;
}

/** Charge le registre à partir du fichier racine. */
export function loadRegistry(rootFile: string, options: LoadOptions = {}): Registry {
  const statAt = (options.now ?? Date.now)();
  const ctx = newContext(options.stat ?? defaultStat, options.read ?? ((file) => readFileSync(file, 'utf8')), {
    config: options.poste, env: options.stationEnv ?? processStationEnv(), os: options.osDirs,
  });
  loadManifest(path.resolve(rootFile), [], ctx);
  // Fournisseurs du poste (#11) : avant les vérifications croisées, qui portent sur le registre entier.
  const federation = options.federation && loadFederation(options.federation, {
    watch: (file) => watch(ctx, file),
    probe: (file) => probeManifest(file, ctx),
    read: (file) => ctx.read(file),
    load: (file) => loadManifest(file, [], ctx, { file: '<config>', line: 0 }, true),
    error: (issue) => ctx.errors.push(issue),
    warning: (issue) => ctx.warnings.push(issue),
  });
  if (options.poste) checkStationOrphans(options.poste, ctx, federation?.providers ?? []);
  // Sondes d'abord : une sonde retirée ne doit laisser aucun `state_of` pendant.
  checkTriggerRefs(ctx);
  checkStateRefs(ctx);
  const resolved = resolveJourneys(ctx.journeys, ctx.actions);
  ctx.errors.push(...resolved.errors);
  ctx.warnings.push(...resolved.warnings);
  return {
    actions: ctx.actions, journeys: resolved.journeys, errors: ctx.errors, warnings: ctx.warnings,
    files: [...ctx.files.values()], statAt, promptRefs: ctx.promptRefs, drift: ctx.drift, fileErrors: ctx.fileErrors,
    rootBroken: ctx.rootBroken, ...(federation && { providers: federation.providers, providerRoots: federation.roots }),
  };
}

/**
 * Lecture jetable d'un manifeste fournisseur (#11) : nom, état du fichier et résumé des actions, dans un contexte neuf
 * qui ne fusionne rien au registre (ni action, ni erreur, ni fichier surveillé).
 */
function probeManifest(file: string, ctx: Context): ManifestProbe {
  const scratch = newContext(ctx.stat, ctx.read, ctx.station);
  loadManifest(file, [], scratch);
  const actions = scratch.actions.slice(0, MAX_PROVIDER_SUMMARY_ACTIONS).map((action) => ({
    id: action.id, label: action.label, allowedTools: [...action.allowedTools],
    proposableTools: action.runner === 'claude' ? [...(action.proposableTools ?? [])] : [],
    addDirs: action.runner === 'claude' ? [...(action.addDirs ?? [])] : [],
  }));
  const name = scratch.manifestProvider ?? defaultProvider(file);
  if (!scratch.rootBroken) return { name, state: 'ok', actions };
  const signature = scratch.files.get(identity(file))?.signature;
  const absent = signature?.state === 'absent' || (signature?.state === 'error' && signature.code === 'EISDIR');
  return { name, state: absent ? 'absent' : 'invalide', reason: scratch.errors[0]?.message ?? 'manifeste invalide', actions: [] };
}

/** state_of : la cible doit être une autre action cloud-trigger du registre ; une cible visée deux fois est signalée. */
/**
 * Valeur de `config.yaml` qu'un fournisseur chargé ne déclare pas, ou dont aucun fournisseur connu ne porte le nom
 * (D444) : erreur visible. Fournisseur connu mais non chargé (en attente, refusé, écarté, absent, invalide) : silence.
 */
function checkStationOrphans(config: StationConfig, ctx: Context, providers: readonly ProviderStatus[]): void {
  for (const [provider, values] of Object.entries(config)) {
    if (ctx.stationBroken.has(provider)) continue;
    const declared = ctx.stationDeclared.get(provider);
    if (declared === undefined && providers.some((status) => status.name === provider)) continue;
    for (const name of Object.keys(values)) {
      if (declared?.has(name)) continue;
      ctx.errors.push({
        file: '<config>', line: 0, field: `poste.${provider}.${name}`,
        message: declared === undefined
          ? `poste.${provider}.${name} : aucun fournisseur nommé « ${provider} » ; corriger ou retirer la clé de config.yaml`
          : name === STATION_PROVIDER_DIR
            ? `poste.${provider}.${name} : valeur réservée, fournie d'office ; retirer la clé de config.yaml`
            : `poste.${provider}.${name} : valeur que le manifeste de ${provider} ne déclare pas ; corriger ou retirer la clé de config.yaml`,
      });
    }
  }
}

function checkStateRefs(ctx: Context): void {
  const byTarget = new Map<string, { id: string; at: RegistryIssue }[]>();
  for (const ref of ctx.stateRefs) {
    if (ref.target === ref.id) {
      ctx.warnings.push({ ...ref.at, message: `state_of vise l'action elle-même (« ${ref.id} »)` });
      continue;
    }
    const target = ctx.actions.find((action) => action.id === ref.target);
    if (!target) {
      ctx.warnings.push({ ...ref.at, message: `state_of : action « ${ref.target} » absente du registre` });
      continue;
    }
    if (target.runner !== 'cloud-trigger') {
      ctx.warnings.push({ ...ref.at, message: `state_of : « ${ref.target} » n'est pas une action cloud-trigger (runner ${target.runner})` });
      continue;
    }
    byTarget.set(ref.target, [...(byTarget.get(ref.target) ?? []), { id: ref.id, at: ref.at }]);
  }
  for (const [target, refs] of byTarget) {
    if (refs.length < 2) continue;
    const ids = refs.map((ref) => ref.id).join(', ');
    for (const ref of refs.slice(1)) {
      ctx.warnings.push({ ...ref.at, message: `plusieurs actions lisent l'état de « ${target} » (${ids}) : la carte prend le run le plus récent` });
    }
  }
}

/**
 * Cibles de `declenche` (ADR-0052), une fois tout le registre chargé : la cible existe, n'est ni la sonde ni une
 * cloud-trigger, ne déclare pas elle-même `declenche` (pas de sondes en chaîne), n'attend pas les questions d'un autre
 * run (le CLI la refuse au départ), les paramètres des gabarits existent chez elle, couvrent ses obligatoires et
 * n'alimentent aucun paramètre de type `path` (une valeur `C:..` sortirait de la base). Une sonde fautive est
 * retirée du registre avec ses erreurs, comme toute action fautive ; ce retrait peut en entraîner un autre (une sonde
 * visant une sonde retirée) : on repart tant qu'il y en a un.
 */
function checkTriggerRefs(ctx: Context): void {
  for (let again = true; again;) {
    again = false;
    for (const ref of [...ctx.triggerRefs]) {
      const problems: Array<{ line: number; message: string }> = [];
      ref.rules.forEach((rule, index) => {
        const line = ref.lines[index] || ref.at.line;
        const bad = (message: string) => problems.push({ line, message: `declenche « ${rule.evenement} » : ${message}` });
        if (rule.action === ref.id) return bad("l'action cible est la sonde elle-même");
        const target = ctx.actions.find((action) => action.id === rule.action);
        if (!target) return bad(`action « ${rule.action} » absente du registre`);
        if (target.runner === 'cloud-trigger') return bad(`« ${rule.action} » est une action cloud-trigger : elle se lit, elle ne se lance pas`);
        if (target.runner === 'claude' && target.declenche !== undefined) return bad(`« ${rule.action} » déclare elle-même declenche : pas de sondes en chaîne`);
        if (target.runner === 'claude' && (target.proposableTools?.length ?? 0) > 0) return bad(`« ${rule.action} » déclare proposable_tools : une cible de sonde n'écrit rien`);
        if (questionsParamOf(target) !== null) return bad(`« ${rule.action} » reçoit les questions d'un autre run (paramètre questions) : le CLI la refuse au départ`);
        const declared = new Map(target.params.map((param) => [param.name, param]));
        const given = Object.keys(rule.params ?? {});
        for (const name of given) {
          const param = declared.get(name);
          if (!param) bad(`paramètre « ${name} » inconnu de « ${rule.action} »`);
          else if (param.type === 'path') bad(`le paramètre « ${name} » est de type path : un gabarit ne l'alimente pas (une valeur C:.. sortirait de la base)`);
        }
        for (const param of target.params) {
          if (param.required && param.default === undefined && !given.includes(param.name)) {
            bad(`le paramètre obligatoire « ${param.name} » de « ${rule.action} » n'est pas couvert`);
          }
        }
      });
      if (problems.length === 0) continue;
      for (const problem of problems) ctx.errors.push({ file: ref.at.file, line: problem.line, field: 'declenche', message: problem.message });
      ctx.triggerRefs.splice(ctx.triggerRefs.indexOf(ref), 1);
      const at = ctx.actions.findIndex((action) => action.id === ref.id);
      if (at >= 0) {
        const [removed] = ctx.actions.splice(at, 1);
        ctx.declared.delete(removed.id);
        // Une sonde retirée ne laisse pas de `state_of` pendant : sa lecture d'état disparaît avec elle.
        for (let index = ctx.stateRefs.length - 1; index >= 0; index--) if (ctx.stateRefs[index].id === removed.id) ctx.stateRefs.splice(index, 1);
        if (removed.runner === 'claude' && removed.provides !== undefined && ctx.providers.get(removed.provides)?.id === removed.id) ctx.providers.delete(removed.provides);
        for (const promptRef of ref.promptRefs) promptRef.valid = false;
        again = true;
      }
    }
  }
}

/**
 * Lit `declenche` (ADR-0052) : liste de 20 lignes au plus `{ evenement, action, params? }`. Forme, motifs, unicité de
 * `evenement` et jetons des gabarits ici ; la cible et la couverture de ses paramètres dans checkTriggerRefs. Toute
 * erreur : un diagnostic et aucune table (l'action n'est pas chargée).
 */
function readTriggerRules(
  value: unknown, actionId: string | undefined, fail: (at: unknown, message: string) => void, lineOf: (node: unknown, fallback?: number) => number,
): { rules: TriggerRule[]; lines: number[] } | undefined {
  if (isScalar(value) && value.value === null) return undefined;
  if (!isSeq(value) || value.items.length === 0) {
    fail(value, 'liste non vide de { evenement, action, params } attendue');
    return undefined;
  }
  if (value.items.length > MAX_TRIGGER_RULES) {
    fail(value, `${value.items.length} lignes, ${MAX_TRIGGER_RULES} au plus`);
    return undefined;
  }
  if (actionId !== undefined && !TRIGGER_SOURCE_PATTERN.test(actionId)) {
    fail(value, `l'id d'une sonde (« ${actionId.slice(0, 60)} ») doit respecter ^[a-z0-9][a-z0-9-]{0,39}$ : il sert de source aux départs automatiques (ADR-0050)`);
    return undefined;
  }
  const rules: TriggerRule[] = [];
  const lines: number[] = [];
  const seen = new Set<string>();
  let ok = true;
  const scalarText = (node: unknown): string | undefined => {
    if (!isScalar(node)) return undefined;
    const raw = node.value;
    return typeof raw === 'string' || typeof raw === 'number' ? String(raw) : undefined;
  };
  for (const item of value.items) {
    const line = lineOf(item, 0);
    if (!isMap(item)) {
      fail(item, 'chaque ligne doit être un objet { evenement, action, params }');
      ok = false;
      continue;
    }
    let lineOk = true;
    for (const pair of item.items) {
      const key = keyOf(pair);
      if (!['evenement', 'action', 'params'].includes(key)) {
        fail(pair.key, `clé inconnue « ${key.slice(0, 40)} » (attendu : evenement, action, params)`);
        lineOk = false;
      }
    }
    const evenementNode = item.get('evenement', true);
    const evenement = scalarText(evenementNode);
    if (evenement === undefined || !TRIGGER_EVENT_PATTERN.test(evenement)) {
      fail(evenementNode ?? item, 'evenement : minuscules, chiffres et tirets, 40 caractères, jamais de tiret en tête');
      lineOk = false;
    } else if (seen.has(evenement)) {
      fail(evenementNode, `evenement « ${evenement} » en double`);
      lineOk = false;
    } else seen.add(evenement);
    const targetNode = item.get('action', true);
    const target = scalarText(targetNode);
    if (target === undefined || !ID_PATTERN.test(target)) {
      fail(targetNode ?? item, "action : id d'une action du registre attendu");
      lineOk = false;
    }
    let params: Record<string, string> | undefined;
    const paramsNode = item.get('params', true);
    if (paramsNode !== undefined && !(isScalar(paramsNode) && paramsNode.value === null)) {
      if (!isMap(paramsNode)) {
        fail(paramsNode, 'params : objet { nom: gabarit } attendu');
        lineOk = false;
      } else {
        params = {};
        for (const pair of paramsNode.items) {
          const name = keyOf(pair);
          const template = scalarText(pair.value);
          if (!PARAM_NAME_PATTERN.test(name)) {
            fail(pair.key, `params : nom de paramètre « ${name.slice(0, 40)} » invalide`);
            lineOk = false;
          } else if (Object.hasOwn(params, name)) {
            fail(pair.key, `params : « ${name} » en double`);
            lineOk = false;
          } else if (template === undefined) {
            fail(pair.value ?? pair.key, `params.${name} : texte attendu`);
            lineOk = false;
          } else {
            const problem = triggerTemplateProblem(template);
            if (problem !== null) {
              fail(pair.value ?? pair.key, `params.${name} : ${problem}`);
              lineOk = false;
            } else params[name] = template;
          }
        }
      }
    }
    if (!lineOk || evenement === undefined || target === undefined) {
      ok = false;
      continue;
    }
    rules.push({ evenement, action: target, ...(params !== undefined && Object.keys(params).length > 0 && { params }) });
    lines.push(line);
  }
  return ok ? { rules, lines } : undefined;
}

/** Lignes des éléments d'une liste YAML (vide si ce n'en est pas une). */
function seqLines(value: unknown, lineOf: (node: unknown, fallback?: number) => number, fallback: number): number[] {
  return isSeq(value) ? value.items.map((item) => lineOf(item, fallback)) : [];
}

function identity(file: string): string {
  return process.platform === 'win32' ? file.toLowerCase() : file;
}

/**
 * `federated` : manifeste d'un fournisseur chargé par la fédération (#11), cité depuis la configuration (`includedFrom`
 * vaut `<config>`) : ses erreurs de fichier portent le champ `providers`, et son bloc `drift` est permis (D400).
 */
function loadManifest(
  file: string, stack: string[], ctx: Context, includedFrom?: SourceLocation, federated = false, inherited?: StationScope,
): void {
  const where = federated ? { ...includedFrom!, field: 'providers' } : includedFrom ?? { file, line: 0 };
  // Signé avant tout, même dans un cycle ou introuvable : le créer ou le réparer recharge le registre.
  const signature = watch(ctx, file);
  if (stack.includes(identity(file))) {
    ctx.errors.push({ ...where, field: 'include', message: `cycle d'include : ${file} s'inclut lui-même` });
    return;
  }
  if (signature.state === 'absent' || (signature.state === 'error' && signature.code === 'EISDIR')) {
    ctx.fileErrors++;
    if (!includedFrom) ctx.rootBroken = true;
    ctx.errors.push({ ...where, field: federated ? 'providers' : includedFrom ? 'include' : undefined, message: `manifeste introuvable : ${file}` });
    return;
  }
  if (signature.state === 'error') {
    ctx.fileErrors++;
    if (!includedFrom) ctx.rootBroken = true;
    ctx.errors.push({ ...where, message: `lecture impossible de ${file} : ${signature.code}` });
    return;
  }

  let text: string;
  try {
    text = ctx.read(file);
  } catch (error) {
    ctx.fileErrors++;
    if (!includedFrom) ctx.rootBroken = true;
    ctx.errors.push({ ...where, message: `lecture impossible de ${file} : ${(error as Error).message}` });
    return;
  }

  const lineCounter = new LineCounter();
  const doc = parseDocument(text, { lineCounter });
  if (doc.errors.length > 0) {
    ctx.fileErrors++;
    if (!includedFrom) ctx.rootBroken = true;
    // Une erreur de syntaxe invalide le fichier entier, pas les autres manifestes.
    for (const error of doc.errors) {
      ctx.errors.push({ file, line: error.linePos?.[0].line ?? 0, message: `YAML invalide : ${error.message.split('\n')[0]}` });
    }
    return;
  }

  const lineOf = (node: unknown, fallback = 0): number => {
    const range = (node as { range?: [number, number, number] } | null)?.range;
    return range ? lineCounter.linePos(range[0]).line : fallback;
  };

  if (doc.contents === null) return; // Manifeste vide : rien à déclarer.
  if (!isMap(doc.contents)) {
    ctx.fileErrors++;
    if (!includedFrom) ctx.rootBroken = true;
    ctx.errors.push({ file, line: lineOf(doc.contents, 1), message: 'le manifeste doit être un objet (provider, include, actions)' });
    return;
  }
  const root = doc.contents;

  for (const pair of root.items) {
    const key = keyOf(pair);
    if (!MANIFEST_KEYS.has(key)) {
      ctx.warnings.push({ file, line: lineOf(pair.key), field: key, message: 'champ inconnu, ignoré' });
    }
  }

  let provider = defaultProvider(file);
  const providerNode: unknown = root.get('provider', true);
  if (providerNode !== undefined) {
    if (isScalar(providerNode) && typeof providerNode.value === 'string' && providerNode.value.trim()) {
      provider = providerNode.value.trim();
    } else {
      ctx.errors.push({ file, line: lineOf(providerNode), field: 'provider', message: 'doit être un texte non vide' });
    }
  }
  // Nom réservé (#51, ADR-0066) : les runs d'un fournisseur nommé comme l'OS passeraient pour de la maintenance, lus
  // d'office et masqués par défaut. Seul le manifeste de l'OS, hors d'un dossier `.izy-os`, le porte.
  if ((federated || inProviderDir(file)) && isOsProvider(provider)) {
    ctx.errors.push({ file, line: lineOf(providerNode ?? root, 1), field: 'provider', message: `« ${provider} » : nom réservé à iZy OS, un fournisseur en prend un autre` });
    if (!includedFrom) ctx.rootBroken = true;
    return;
  }
  if (stack.length === 0) ctx.manifestProvider = provider;

  // Valeurs de poste (#221, D436) : déclarées dans un manifeste chargé hors include ; un inclus prend celles qui l'incluent.
  const posteNode: unknown = root.get('poste', true);
  const included = includedFrom !== undefined && !federated;
  let declared = new Map<string, StationDeclaration>();
  if (included) {
    if (posteNode !== undefined) {
      const keyNode = root.items.find((pair) => keyOf(pair) === 'poste')?.key;
      ctx.warnings.push({ file, line: lineOf(keyNode, 0), field: 'poste', message: 'poste ignoré dans un manifeste inclus : les valeurs du manifeste qui l\'inclut s\'appliquent' });
    }
  } else {
    const read = readStationDeclarations(
      posteNode,
      (at, message) => ctx.errors.push({ file, line: lineOf(at, 0), field: 'poste', message }),
      (at, message) => ctx.warnings.push({ file, line: lineOf(at, 0), field: 'poste', message }),
    );
    declared = read.declared;
    if (read.broken) ctx.stationBroken.add(provider);
    const known = ctx.stationDeclared.get(provider) ?? new Set<string>();
    for (const name of declared.keys()) known.add(name);
    ctx.stationDeclared.set(provider, known);
  }
  const station: StationScope = included && inherited ? inherited : {
    provider, providerDir: providerDir(file), declared, env: ctx.station.env,
    // Propriété propre seulement : un fournisseur nommé `constructor` ne lit pas Object.prototype.
    configured: ctx.station.config !== undefined && Object.hasOwn(ctx.station.config, provider) ? ctx.station.config[provider] : undefined,
    sign: (target) => watch(ctx, target), kind: pathKind, cache: new Map(), os: ctx.station.os,
  };

  const dir = path.dirname(file);
  const driftNode = root.get('drift', true);
  if (driftNode !== undefined) {
    const keyNode = root.items.find((pair) => keyOf(pair) === 'drift')?.key;
    if (includedFrom && !federated) {
      ctx.warnings.push({ file, line: lineOf(keyNode, 0), field: 'drift', message: 'drift ignoré hors d\'actions.yaml racine' });
    } else {
      readDrift(driftNode, { file, dir, provider, lineOf }, ctx);
    }
  }
  const nextStack = [...stack, identity(file)];

  // Ordre déterministe : includes dans l'ordre déclaré, puis actions propres.
  const includeNode = root.get('include', true);
  if (includeNode !== undefined) {
    if (!isSeq(includeNode)) {
      ctx.errors.push({ file, line: lineOf(includeNode), field: 'include', message: 'doit être une liste de chemins' });
    } else {
      for (const item of includeNode.items) {
        if (isScalar(item) && typeof item.value === 'string' && item.value.trim()) {
          loadManifest(path.resolve(dir, item.value), nextStack, ctx, { file, line: lineOf(item) }, false, station);
        } else {
          ctx.errors.push({ file, line: lineOf(item), field: 'include', message: 'chaque élément doit être un chemin' });
        }
      }
    }
  }

  const journeysNode = root.get('parcours', true);
  if (journeysNode !== undefined && !(isScalar(journeysNode) && journeysNode.value === null)) {
    ctx.journeys.push(...readJourneys(journeysNode, { file, provider, lineOf }, ctx));
  }

  const actionsNode = root.get('actions', true);
  if (actionsNode === undefined || (isScalar(actionsNode) && actionsNode.value === null)) return;
  if (!isSeq(actionsNode)) {
    ctx.errors.push({ file, line: lineOf(actionsNode), field: 'actions', message: 'doit être une liste' });
    return;
  }
  for (const item of actionsNode.items) {
    if (!isMap(item)) {
      ctx.errors.push({ file, line: lineOf(item), field: 'actions', message: 'chaque action doit être un objet' });
      continue;
    }
    readAction(item, { file, dir, provider, lineOf, station }, ctx);
  }
}

/** Motif de glob refusé : chemin absolu, lettre de lecteur, segment `..`. */
function unsafePattern(pattern: string): boolean {
  return path.isAbsolute(pattern) || /^[a-zA-Z]:/.test(pattern) || /^[\\/]/.test(pattern) || pattern.split(/[\\/]/).includes('..');
}

/**
 * Bloc `drift` (R3, ADR-0013), racine seulement : liste de { dir, glob, ignore }. La syntaxe est validée ici ;
 * l'existence du dossier est vérifiée au parcours, par le serveur seul (le CLI ne parcourt rien).
 */
function readDrift(value: unknown, manifest: ManifestInfo, ctx: Context): void {
  const { file, dir, lineOf } = manifest;
  if (!isSeq(value)) {
    ctx.errors.push({ file, line: lineOf(value), field: 'drift', message: 'doit être une liste de { dir, glob, ignore }' });
    return;
  }
  value.items.forEach((item, index) => {
    const at = lineOf(item);
    const fail = (key: string, message: string, node?: unknown) =>
      ctx.errors.push({ file, line: node === undefined ? at : lineOf(node, at), field: `drift.${index}.${key}`, message });
    if (!isMap(item)) {
      fail('', 'chaque élément doit être un objet { dir, glob, ignore }');
      return;
    }
    for (const pair of item.items) {
      const key = keyOf(pair);
      if (!DRIFT_KEYS.has(key)) ctx.warnings.push({ file, line: lineOf(pair.key, at), field: `drift.${index}.${key}`, message: 'champ inconnu, ignoré' });
    }
    let ok = true;
    const textOf = (key: string): string | undefined => {
      const node = item.get(key, true);
      if (isScalar(node) && typeof node.value === 'string' && node.value.trim()) return node.value.trim();
      fail(key, node === undefined ? 'champ requis absent' : 'doit être un texte non vide', node);
      ok = false;
      return undefined;
    };
    const dirText = textOf('dir');
    const glob = textOf('glob');
    let resolved: string | undefined;
    if (dirText !== undefined) {
      resolved = path.resolve(dir, dirText);
      if (/^[\\/]{2}/.test(dirText) || /^[\\/]{2}/.test(resolved) || path.parse(resolved).root === resolved) {
        fail('dir', `dossier refusé (racine de volume ou chemin réseau) : ${resolved}`, item.get('dir', true));
        ok = false;
      }
    }
    if (glob !== undefined && unsafePattern(glob)) {
      fail('glob', `motif « ${glob} » refusé (chemin absolu, lecteur ou ..)`, item.get('glob', true));
      ok = false;
    }
    const ignore: string[] = [];
    const ignoreNode = item.get('ignore', true);
    if (ignoreNode !== undefined) {
      if (!isSeq(ignoreNode)) {
        fail('ignore', 'doit être une liste de motifs', ignoreNode);
        ok = false;
      } else {
        for (const entry of ignoreNode.items) {
          if (isScalar(entry) && typeof entry.value === 'string' && entry.value.trim() && !unsafePattern(entry.value.trim())) {
            ignore.push(entry.value.trim());
          } else {
            fail('ignore', `motif refusé : ${isScalar(entry) ? String(entry.value) : '(non texte)'}`, entry);
            ok = false;
          }
        }
      }
    }
    if (ok && resolved !== undefined && glob !== undefined) ctx.drift.push({ dir: resolved, glob, ignore, source: { file, line: at } });
  });
}

/** Manifeste rangé dans un dossier `.izy-os` (convention fournisseur, ADR-0062) ; casse ignorée sous Windows. */
function inProviderDir(file: string): boolean {
  const name = path.basename(path.dirname(file));
  return (process.platform === 'win32' ? name.toLowerCase() : name) === '.izy-os';
}

function defaultProvider(file: string): string {
  return inProviderDir(file) ? path.basename(path.dirname(path.dirname(file))) : OS_PROVIDER;
}

/**
 * Lit `details` (ADR-0040) : une map dont les clés sont dans DETAILS_KEYS, chaque valeur validée par descriptionProblem.
 * Absent ou nul : rien. Au moindre problème, aucun details et un diagnostic par problème (`field: 'details'`, ligne du
 * nœud fautif), poussés par l'appelant une fois l'action acceptée.
 */
function readDetails(
  value: unknown,
  issue: (at: unknown, message: string) => RegistryIssue,
): { details: ActionDetails | undefined; issues: RegistryIssue[] } {
  if (value === undefined || (isScalar(value) && value.value === null)) return { details: undefined, issues: [] };
  const expected = DETAILS_KEYS.join(', ');
  if (!isMap(value)) return { details: undefined, issues: [issue(value, `map attendue (clés : ${expected})`)] };
  if (value.items.length === 0) return { details: undefined, issues: [issue(value, `map vide : au moins une clé parmi ${expected}`)] };
  const issues: RegistryIssue[] = [];
  const details: ActionDetails = {};
  for (const pair of value.items) {
    const key = keyOf(pair);
    if (!(DETAILS_KEYS as readonly string[]).includes(key)) {
      issues.push(issue(pair.key, `clé inconnue « ${key.slice(0, 40)} » (attendu : ${expected})`));
      continue;
    }
    const raw: unknown = isScalar(pair.value) ? pair.value.value : undefined;
    const problem = descriptionProblem(raw);
    if (problem !== null) issues.push(issue(pair.value ?? pair.key, `${key} : ${problem}`));
    else details[key as keyof ActionDetails] = (raw as string).trim();
  }
  return issues.length > 0 ? { details: undefined, issues } : { details, issues };
}

const CORRECTIONS_KEYS = { nombre: 'count', tel_quel: 'approved', jours: 'days' } as const;

/**
 * Lit `corrections` (ADR-0046) : `true` donne les défauts, une map `{ nombre, tel_quel, jours }` (clés facultatives, entiers
 * dans CORRECTIONS_BOUNDS) les remplace une à une ; `false` ou nul : rien. Toute autre forme : un diagnostic, aucune règle.
 */
function readCorrections(value: unknown, fail: (at: unknown, message: string) => void): CorrectionsRule | undefined {
  if (isScalar(value) && (value.value === null || value.value === false)) return undefined;
  if (isScalar(value) && value.value === true) return { ...CORRECTIONS_DEFAULTS };
  const expected = Object.keys(CORRECTIONS_KEYS).join(', ');
  if (!isMap(value) || value.items.length === 0) {
    fail(value, `true ou map attendue (clés : ${expected})`);
    return undefined;
  }
  const rule: CorrectionsRule = { ...CORRECTIONS_DEFAULTS };
  let ok = true;
  for (const pair of value.items) {
    const key = keyOf(pair);
    if (!Object.hasOwn(CORRECTIONS_KEYS, key)) {
      fail(pair.key, `clé inconnue « ${key.slice(0, 40)} » (attendu : ${expected})`);
      ok = false;
      continue;
    }
    const field = CORRECTIONS_KEYS[key as keyof typeof CORRECTIONS_KEYS];
    const [min, max] = CORRECTIONS_BOUNDS[field];
    const raw: unknown = isScalar(pair.value) ? pair.value.value : undefined;
    if (typeof raw !== 'number' || !Number.isInteger(raw) || raw < min || raw > max) {
      fail(pair.value ?? pair.key, `${key} : entier de ${min} à ${max} attendu`);
      ok = false;
      continue;
    }
    rule[field] = raw;
  }
  return ok ? rule : undefined;
}

function keyOf(pair: Pair): string {
  return isScalar(pair.key) ? String(pair.key.value) : String(pair.key);
}

interface ManifestInfo {
  file: string;
  dir: string;
  provider: string;
  lineOf: (node: unknown, fallback?: number) => number;
  /** Valeurs de poste du manifeste (#221) ; absent : les références sont refusées comme non déclarées. */
  station?: StationScope;
}

/** Entrées tombées (#231, D479), regroupées par valeur facultative dans l'ordre de la première citation. */
function groupOmissions(omissions: readonly StationOmission[], station: StationScope | undefined): StationOmitted[] {
  const byName = new Map<string, StationOmitted>();
  for (const omission of omissions) {
    for (const name of omission.names) {
      let entry = byName.get(name);
      if (!entry) {
        const description = station?.declared.get(name)?.description;
        entry = { name, ...(description !== undefined && { description }), addDirs: [], allowedTools: [] };
        byName.set(name, entry);
      }
      (omission.field === 'add_dirs' ? entry.addDirs : entry.allowedTools).push(omission.entry);
    }
  }
  return [...byName.values()];
}

function readAction(map: YAMLMap, manifest: ManifestInfo, ctx: Context): void {
  const { file, dir, provider, lineOf } = manifest;
  const start = lineOf(map, 0);
  // Valeurs de poste (#221, ADR-0065) : substituées dans les nœuds avant toute autre lecture, pour que le reste de
  // l'action ne voie que des chaînes concrètes. Un problème refuse l'action, une fois ses consignes déclarées (dérive).
  const { issues: stationIssues, omissions, outputRoots } = manifest.station ? applyStationValues(map, manifest.station) : { issues: [], omissions: [], outputRoots: [] };
  const stationOmitted = groupOmissions(omissions, manifest.station);
  const errors: RegistryIssue[] = [];
  const fail = (field: string, message: string, node?: unknown) => {
    errors.push({ file, line: node === undefined ? start : lineOf(node, start), field, message });
  };

  const node = (key: string) => map.get(key, true);
  const text = (key: string, required: boolean): string | undefined => {
    const value = node(key);
    if (value === undefined || (isScalar(value) && value.value === null)) {
      if (required) fail(key, 'champ requis absent');
      return undefined;
    }
    if (isScalar(value) && (typeof value.value === 'string' || typeof value.value === 'number')) {
      const result = String(value.value).trim();
      if (result) return result;
    }
    fail(key, 'doit être un texte non vide', value);
    return undefined;
  };
  const list = (key: string): string[] => {
    const value = node(key);
    if (value === undefined || (isScalar(value) && value.value === null)) return [];
    if (!isSeq(value)) {
      fail(key, 'doit être une liste', value);
      return [];
    }
    const result: string[] = [];
    for (const item of value.items) {
      if (isScalar(item) && (typeof item.value === 'string' || typeof item.value === 'number')) {
        result.push(String(item.value));
      } else {
        fail(key, 'chaque élément doit être un texte', item);
      }
    }
    return result;
  };
  // Un prompt_file déclaré compte comme déclaré pour la dérive quel que soit le reste de l'action (runner faux, prompt
  // et prompt_file ensemble…) : ADR-0013, « valide ou non ». Lu sans erreur ici (text() la signalera au besoin).
  // Un skill_file suit la même règle : c'est la consigne de l'action, signée et surveillée de la même façon.
  const promptRefs: PromptRef[] = [];
  for (const key of ['prompt_file', 'skill_file']) {
    const fileNode = map.get(key, true);
    if (!isScalar(fileNode) || typeof fileNode.value !== 'string' || !fileNode.value.trim()) continue;
    if (hasStationReference(fileNode.value)) continue; // Valeur de poste refusée : l'action l'est aussi.
    const resolved = path.resolve(dir, fileNode.value.trim());
    const ref: PromptRef = { path: resolved, source: { file, line: start }, valid: false };
    promptRefs.push(ref);
    ctx.promptRefs.push(ref);
    watch(ctx, resolved);
  }
  if (stationIssues.length > 0) {
    for (const issue of stationIssues) ctx.errors.push({ file, line: lineOf(issue.node, start), field: issue.field, message: issue.message, ...(issue.pending && { kind: 'poste' as const }) });
    return;
  }
  /** Fichier référencé (prompt_file, command) : signé et surveillé même introuvable. */
  const existingFile = (key: string, required: boolean): string | undefined => {
    const value = text(key, required);
    if (value === undefined) return undefined;
    const resolved = path.resolve(dir, value);
    const signature = watch(ctx, resolved);
    if (signature.state === 'absent' || (signature.state === 'error' && signature.code === 'EISDIR')) {
      fail(key, `fichier introuvable : ${resolved}`, node(key));
      return undefined;
    }
    if (signature.state === 'error') {
      fail(key, `lecture impossible de ${resolved} : ${signature.code}`, node(key));
      return undefined;
    }
    return resolved;
  };

  const id = text('id', true);
  if (id !== undefined && !ID_PATTERN.test(id)) fail('id', 'minuscules, chiffres et tirets seulement', node('id'));
  const label = text('label', true);

  const runnerText = text('runner', true);
  let runner: RunnerKind | undefined;
  if (runnerText !== undefined) {
    if ((RUNNERS as readonly string[]).includes(runnerText)) {
      runner = runnerText as RunnerKind;
    } else {
      fail('runner', `runner inconnu « ${runnerText} » (attendu : ${RUNNERS.join(', ')})`, node('runner'));
    }
  }

  // Runner illisible : on ne sait pas quels champs propres attendre, donc pas d'avertissement dessus.
  const runnerKeys = runner ? RUNNER_KEYS[runner] : Object.values(RUNNER_KEYS).flat();
  const known = new Set([...COMMON_KEYS, ...runnerKeys]);
  for (const pair of map.items) {
    const key = keyOf(pair);
    if (!known.has(key)) {
      ctx.warnings.push({ file, line: lineOf(pair.key, start), field: key, message: 'champ inconnu, ignoré' });
    }
  }

  const cwdText = text('cwd', false);
  const cwd = cwdText === undefined ? dir : path.resolve(dir, cwdText);

  const params = readParams(node('params'), dir, fail);

  let timeoutMs = DEFAULT_TIMEOUT_MS;
  const timeoutText = text('timeout', false);
  if (timeoutText !== undefined) {
    const parsed = parseDuration(timeoutText);
    if (parsed === null) fail('timeout', `durée illisible « ${timeoutText} » (exemples : 90s, 15m, 1h)`, node('timeout'));
    else timeoutMs = parsed;
  }

  const allowedTools = list('allowedTools');
  const outputs = list('outputs');
  for (const pattern of outputs) {
    // Un fichier produit reste sous le cwd de l'action : ni chemin absolu, ni segment .. (R14).
    if (path.isAbsolute(pattern) || /^[a-zA-Z]:/.test(pattern) || pattern.split(/[\/]/).includes('..')) {
      fail('outputs', `glob « ${pattern} » hors du dossier de l'action (chemin absolu ou ..)`, node('outputs'));
    }
  }
  const model = text('model', false);

  let gainMinutes: number | undefined;
  const gainNode = node('gain_minutes');
  if (gainNode !== undefined) {
    if (isScalar(gainNode) && typeof gainNode.value === 'number' && gainNode.value >= 0) gainMinutes = gainNode.value;
    else fail('gain_minutes', 'doit être un nombre positif', gainNode);
  }

  const url = readUrl(text('url', false), fail, node('url'));

  const schedule = text('schedule', false);
  if (schedule !== undefined && /[\r\n]/.test(schedule)) fail('schedule', 'doit tenir sur une seule ligne', node('schedule'));
  else if (schedule !== undefined && schedule.length > MAX_SCHEDULE_LENGTH) {
    fail('schedule', `${schedule.length} caractères, ${MAX_SCHEDULE_LENGTH} au plus`, node('schedule'));
  }
  const scheduleOk = schedule !== undefined && !/[\r\n]/.test(schedule) && schedule.length <= MAX_SCHEDULE_LENGTH;

  // description (ADR-0034) : texte brut affiché, jamais interprété. Une description refusée est un diagnostic non bloquant :
  // l'action se charge sans elle, l'erreur est poussée dans registry.errors une fois l'action acceptée.
  let description: string | undefined;
  let descriptionIssue: RegistryIssue | undefined;
  const descriptionNode = node('description');
  if (descriptionNode !== undefined && !(isScalar(descriptionNode) && descriptionNode.value === null)) {
    const value: unknown = isScalar(descriptionNode) ? descriptionNode.value : undefined;
    const problem = descriptionProblem(value);
    if (problem !== null) descriptionIssue = { file, line: lineOf(descriptionNode, start), field: 'description', message: problem };
    else description = (value as string).trim();
  }

  // details (ADR-0040) : texte brut de l'infobulle, par partie. Même règle que description, par valeur ; tout problème (map
  // vide, clé inconnue, valeur refusée) est un diagnostic non bloquant et l'action se charge sans details.
  const { details, issues: detailsIssues } = readDetails(node('details'), (at, message) => ({
    file, line: lineOf(at, start), field: 'details', message,
  }));

  const stateOf = text('state_of', false);
  if (stateOf !== undefined && !ID_PATTERN.test(stateOf)) fail('state_of', 'id d\'action attendu : minuscules, chiffres et tirets seulement', node('state_of'));
  const stateOfOk = stateOf !== undefined && ID_PATTERN.test(stateOf);

  // echeance (#47, D323) : nom d'un paramètre string de l'action, dont la valeur (un jour AAAA-MM-JJ, ou un jour + heure
  // AAAA-MM-JJ_HHMM, #250, ADR-0071) date l'item d'« À décider » ; l'agenda relie une réunion à son run par ce jour et cette heure.
  const echeance = text('echeance', false);
  if (echeance !== undefined) {
    const declared = params.find((param) => param.name === echeance);
    if (!declared) fail('echeance', `paramètre « ${echeance.slice(0, 40)} » absent des params de l'action`, node('echeance'));
    else if (declared.type !== 'string') fail('echeance', `le paramètre « ${declared.name} » doit être de type string (trouvé : ${declared.type})`, node('echeance'));
  }
  const echeanceOk = echeance !== undefined && params.some((param) => param.name === echeance && param.type === 'string');

  // fournit (ADR-0030) : rôle fourni à l'OS, action claude seulement, lancée sans paramètre par le serveur.
  let provides: ProvidesKind | undefined;
  const providesText = text('fournit', false);
  if (providesText !== undefined) {
    if (runner !== undefined && runner !== 'claude') {
      fail('fournit', 'permis seulement sur une action claude', node('fournit'));
    } else if (!(PROVIDES_KINDS as readonly string[]).includes(providesText)) {
      fail('fournit', `valeur « ${providesText.slice(0, 40)} » inconnue (attendu : ${PROVIDES_KINDS.join(', ')})`, node('fournit'));
    } else {
      if (providesText === 'proposition-notion') {
        // Contrat du rôle (#38) : le serveur passe `titre` (et `jira` s'il existe) ; aucun autre paramètre requis sans défaut.
        const needy = params.find((param) => param.name !== 'titre' && param.required && param.default === undefined);
        const typed = params.find((param) => (param.name === 'titre' || param.name === 'jira') && param.type !== 'string' && param.type !== 'text');
        if (!params.some((param) => param.name === 'titre')) fail('fournit', 'le rôle proposition-notion veut un paramètre « titre »', node('fournit'));
        else if (typed) fail('fournit', `le paramètre « ${typed.name} » du rôle proposition-notion doit être de type string ou text (trouvé : ${typed.type})`, node('fournit'));
        else if (needy) fail('fournit', `le paramètre « ${needy.name} » est requis sans valeur par défaut : le serveur ne transmet que « titre » et « jira »`, node('fournit'));
        else provides = providesText;
      } else if (providesText === 'brouillon' || providesText === 'releves') {
        // Contrat du rôle (#46, ADR-0052) : un brouillon à relire, lancé par une sonde avec ses paramètres : aucune contrainte.
        // Même chose pour releves (#159, ADR-0057) : lancé par une sonde (version) ou par la clôture d'un suivi (sujet).
        provides = providesText;
      } else if (providesText === 'recette') {
        // Contrat du rôle (#41, ADR-0038) : Arnaud la lance du catalogue, le serveur ne la lance jamais : aucune contrainte de paramètres.
        provides = providesText;
      } else {
        const needy = params.find((param) => param.required && param.default === undefined);
        if (needy) fail('fournit', `le paramètre « ${needy.name} » est requis sans valeur par défaut : le serveur lance cette action sans paramètre`, node('fournit'));
        else provides = providesText as ProvidesKind;
      }
    }
  }

  // Paramètre questions (ADR-0031, R4) : un seul, action claude seulement ; les autres paramètres sont facultatifs ou ont
  // une valeur par défaut, car l'envoi ne transmet que les questions. Son `{{nom}}` doit figurer dans la consigne en ligne.
  const questionsParams = params.filter((param) => param.type === 'questions');
  if (questionsParams.length > 1) {
    fail('params', `un seul paramètre de type questions par action (trouvés : ${questionsParams.map((param) => param.name).join(', ')})`, node('params'));
  }
  if (questionsParams.length > 0) {
    if (runner !== undefined && runner !== 'claude') {
      fail('params', `le type questions est permis seulement sur une action claude (runner ${runner})`, node('params'));
    }
    const needy = params.find((param) => param.type !== 'questions' && param.required && param.default === undefined);
    if (needy) {
      fail('params', `le paramètre « ${needy.name} » est requis sans valeur par défaut : l'envoi ne transmet que les questions`, node('params'));
    }
  }
  const questionsName = questionsParams.length > 0 ? questionsParams[0].name : undefined;
  /** Avertit quand une consigne en ligne ne porte pas le `{{nom}}` du paramètre questions. */
  const checkQuestionsPlaceholder = (field: string, content: string, at: unknown) => {
    if (questionsName === undefined) return;
    for (const match of content.matchAll(PLACEHOLDER_PATTERN)) if (match[1] === questionsName) return;
    ctx.warnings.push({ file, line: at === undefined ? start : lineOf(at, start), field, message: `{{${questionsName}}} absent : l'action ne recevra pas les questions envoyées` });
  };

  const paramNames = new Set(params.map((param) => param.name));
  const checkPlaceholders = (field: string, content: string, at: unknown) => {
    for (const match of content.matchAll(PLACEHOLDER_PATTERN)) {
      if (!paramNames.has(match[1]) && !(RESERVED_PARAMS as readonly string[]).includes(match[1])) fail(field, `{{${match[1]}}} ne correspond à aucun paramètre déclaré`, at);
    }
  };

  let action: Action | undefined;
  const base = {
    id: id ?? '', label: label ?? '', provider, cwd, params, timeoutMs, allowedTools, outputs, outputRoots,
    ...(model !== undefined && { model }),
    ...(gainMinutes !== undefined && { gainMinutes }),
    ...(url !== undefined && { url }),
    ...(scheduleOk && { schedule }),
    ...(description !== undefined && { description }),
    ...(details !== undefined && { details }),
    ...(stateOfOk && { stateOf }),
    ...(echeanceOk && { echeance }),
    ...(stationOmitted.length > 0 && { stationOmitted }),
    source: { file, line: start },
  };

  if (runner === 'claude') {
    const sources = PROMPT_SOURCES.filter((key) => node(key) !== undefined);
    const skillMode = sources.includes('skill') || sources.includes('skill_file');
    // skill_args : gabarit des arguments, sans objet hors mode skill.
    let skillArgs: string | undefined;
    if (node('skill_args') !== undefined) {
      if (!skillMode) fail('skill_args', 'permis seulement avec skill ou skill_file', node('skill_args'));
      else {
        skillArgs = text('skill_args', false);
        if (skillArgs !== undefined) checkPlaceholders('skill_args', skillArgs, node('skill_args'));
      }
    }
    if (skillMode) checkQuestionsPlaceholder('skill_args', skillArgs ?? '', node('skill_args'));
    const addDirs = readAddDirs(node('add_dirs'), dir, params, fail);
    // Échelle d'autonomie (ADR-0047) : `state/autonomie.json` et `runs/` (marques, meta) sont des données de confiance ; un
    // dossier de travail qui les contient, avec une écriture sans borne, laisserait l'agent s'accorder des outils ou lever une
    // suspension. Avertissement, pas une erreur : rien ne le fait aujourd'hui, la garde le signale s'il arrive.
    const protectedDirs = [stateDir(), runsDir()];
    const workDirs = [cwd, ...addDirs.filter((entry) => !entry.includes('{{'))];
    const exposed = protectedDirs.filter((target) => workDirs.some((work) => {
      const a = path.resolve(work).toLowerCase();
      const b = path.resolve(target).toLowerCase();
      return a === b || isInside(a, b);
    }));
    if (exposed.length > 0) {
      for (const rule of allowedTools) {
        const textRule = rule.trim();
        if (/^(Write|Edit|MultiEdit|NotebookEdit)(\(\s*\*{1,2}\s*\))?$/.test(textRule) || textRule === 'Bash' || textRule === 'PowerShell') {
          ctx.warnings.push({
            file, line: lineOf(node('allowedTools') ?? node('id'), start), field: 'allowedTools',
            message: `${textRule} sans borne et dossier de travail qui contient ${exposed.map((d) => path.basename(d)).join(' et ')} : l'agent pourrait réécrire autonomie.json ou des marques (ADR-0047)`,
          });
        }
      }
    }
    // proposable_tools : noms MCP complets que l'agent pourra proposer (ADR-0015) ; même grammaire que le bloc de CR.
    const proposableTools = list('proposable_tools');
    const proposableNode = node('proposable_tools');
    if (proposableTools.length > MAX_PROPOSABLE_TOOLS) {
      fail('proposable_tools', `${proposableTools.length} entrées, ${MAX_PROPOSABLE_TOOLS} au plus`, proposableNode);
    }
    if (proposableTools.length > 0 && provides !== undefined && (UNATTENDED_READ_ROLES as readonly string[]).includes(provides)) {
      fail('proposable_tools', `le rôle ${provides} est lancé par l'OS sans personne devant : aucun outil proposable (ADR-0055)`, proposableNode);
    }
    const seenTools = new Set<string>();
    for (const tool of proposableTools) {
      if (!isProposableToolName(tool)) {
        fail('proposable_tools', `outil « ${tool.slice(0, 80)} » invalide : nom MCP complet attendu (mcp__serveur__outil), sans joker ni parenthèse`, proposableNode);
      } else if (seenTools.has(tool)) {
        fail('proposable_tools', `outil « ${tool} » en double`, proposableNode);
      }
      seenTools.add(tool);
    }
    // Étape de préparation et isolement de claude (ADR-0019).
    const prepareNode = node('prepare');
    let prepare: PrepareStep | undefined;
    if (prepareNode !== undefined && !(isScalar(prepareNode) && prepareNode.value === null)) {
      if (sources.includes('skill')) {
        fail('prepare', 'interdit avec skill : la commande /skill doit rester seule en tête du message (skill_file est permis)', prepareNode);
      } else {
        prepare = readPrepare(prepareNode, manifest, ctx, fail, promptRefs);
      }
    }
    let mcp: McpMode | undefined;
    const mcpText = text('mcp', false);
    if (mcpText !== undefined) {
      if (isMcpMode(mcpText)) mcp = mcpText;
      else fail('mcp', `valeur « ${mcpText} » inconnue (attendu : ${MCP_MODES.join(', ')})`, node('mcp'));
    }
    // Hooks (ADR-0058) : coupés par défaut ; `keep` les rend à l'action.
    let hooks: HookMode | undefined;
    const hooksText = text('hooks', false);
    if (hooksText !== undefined) {
      if (isHookMode(hooksText)) hooks = hooksText;
      else fail('hooks', `valeur « ${hooksText.slice(0, 40)} » inconnue (attendu : ${HOOK_MODES.join(', ')})`, node('hooks'));
    }
    let settingSources: SettingSource[] | undefined;
    const sourcesNode = node('setting_sources');
    if (sourcesNode !== undefined && !(isScalar(sourcesNode) && sourcesNode.value === null)) {
      const sourcesList = list('setting_sources');
      const bad = sourcesList.filter((entry) => !isSettingSource(entry));
      if (sourcesList.length === 0) fail('setting_sources', `liste non vide attendue (${SETTING_SOURCES.join(', ')})`, sourcesNode);
      else if (bad.length > 0) fail('setting_sources', `source inconnue « ${bad[0].slice(0, 40)} » (attendu : ${SETTING_SOURCES.join(', ')})`, sourcesNode);
      else if (new Set(sourcesList).size !== sourcesList.length) fail('setting_sources', 'source en double', sourcesNode);
      else settingSources = sourcesList as SettingSource[];
    }
    // Fiche d'agent (ADR-0021) : nom au motif, fiche présente dans le cwd de l'action et nommée pareil dans son en-tête.
    let agent: string | undefined;
    const agentText = text('agent', false);
    if (agentText !== undefined) {
      const agentFile = path.join(cwd, '.claude', 'agents', `${agentText}.md`);
      if (!isAgentName(agentText)) {
        fail('agent', `nom « ${agentText.slice(0, 64)} » invalide : minuscules, chiffres et tirets`, node('agent'));
      } else {
        let content: string | undefined;
        try {
          content = ctx.read(agentFile);
        } catch {
          fail('agent', `fiche introuvable : ${agentFile}`, node('agent'));
        }
        if (content !== undefined) {
          const header = /^﻿?---\r?\n([\s\S]*?)\r?\n---/.exec(content)?.[1] ?? '';
          const name = /^name:\s*['"]?([^'"\r\n]+?)['"]?\s*$/m.exec(header)?.[1];
          if (name !== agentText) fail('agent', `la fiche ${agentFile} se nomme « ${(name ?? '').slice(0, 64)} », pas « ${agentText} »`, node('agent'));
          else agent = agentText;
        }
      }
    }
    // Contexte du sujet (ADR-0044, ADR-0045) : booléen ; permis avec skill.
    let subjectContext: true | undefined;
    const contextNode = node('contexte_sujet');
    if (contextNode !== undefined && !(isScalar(contextNode) && contextNode.value === null)) {
      if (!isScalar(contextNode) || typeof contextNode.value !== 'boolean') {
        fail('contexte_sujet', 'doit être un booléen (true ou false)', contextNode);
      } else if (contextNode.value) {
        // Permis avec skill (ADR-0045) : le bloc vient après la commande /skill, qui reste seule en tête du message.
        subjectContext = true;
        // --add-dir donne un accès de travail, pas la lecture seule : une écriture sans chemin laisserait l'agent écrire dans pj/.
        // Sans chemin = nom nu ou chemin tout joker (`Edit(**)`, `Write(*)`) ; `Bash` nu autorise toute commande.
        for (const rule of allowedTools) {
          const text = rule.trim();
          const wide = /^(Write|Edit|MultiEdit|NotebookEdit)(\(\s*\*{1,2}\s*\))?$/.exec(text);
          if (wide !== null) {
            ctx.warnings.push({
              file, line: lineOf(contextNode, start), field: 'contexte_sujet',
              message: `${text} sans chemin dans allowedTools : l'agent pourrait écrire dans les pièces jointes du sujet (--add-dir n'est pas une lecture seule)`,
            });
          } else if (text === 'Bash') {
            ctx.warnings.push({
              file, line: lineOf(contextNode, start), field: 'contexte_sujet',
              message: "Bash sans restriction dans allowedTools : l'agent pourrait écrire dans les pièces jointes du sujet (--add-dir n'est pas une lecture seule)",
            });
          }
        }
      }
    }
    // Sujets actifs (ADR-0053) : valeur unique `actifs`, l'OS ajoute la liste des sujets actifs en fin de consigne. Mêmes
    // règles que contexte_sujet vis-à-vis de skill (permis, le bloc va après la commande /skill).
    // Valeur `suivis` (#159, ADR-0057) : même bloc, suivi des suivis ouverts de chaque sujet.
    let activeSubjectsContext: true | undefined;
    let followupSubjectsContext: true | undefined;
    const activeNode = node('contexte_sujets');
    if (activeNode !== undefined && !(isScalar(activeNode) && activeNode.value === null)) {
      if (!isScalar(activeNode) || (activeNode.value !== 'actifs' && activeNode.value !== 'suivis')) {
        fail('contexte_sujets', 'valeur inconnue (valeurs permises : actifs, suivis)', activeNode);
      } else {
        activeSubjectsContext = true;
        if (activeNode.value === 'suivis') followupSubjectsContext = true;
      }
    }
    if (provides === 'releves' && followupSubjectsContext !== true) {
      fail('fournit', "le rôle releves exige contexte_sujets: suivis (l'agent doit voir les suivis ouverts)", node('fournit'));
    }
    // Corrections réinjectées (ADR-0046) : `true` (défauts) ou `{ nombre, tel_quel, jours }` bornés ; permis avec skill.
    const correctionsNode = node('corrections');
    const corrections = correctionsNode === undefined ? undefined : readCorrections(correctionsNode, (at, message) => fail('corrections', message, at));
    // Sonde d'événements (ADR-0052) : table lue ici, cibles vérifiées une fois le registre chargé (checkTriggerRefs).
    const triggerNode = node('declenche');
    const triggers = triggerNode === undefined ? undefined : readTriggerRules(triggerNode, id, (at, message) => fail('declenche', message, at), lineOf);
    // Déport cloud (#7, ADR-0056) : booléen ; l'éligibilité se vérifie sur l'action entière, une fois construite.
    let cloud: true | undefined;
    const cloudNode = node('cloud');
    if (cloudNode !== undefined && !(isScalar(cloudNode) && cloudNode.value === null)) {
      if (!isScalar(cloudNode) || typeof cloudNode.value !== 'boolean') fail('cloud', 'doit être un booléen (true ou false)', cloudNode);
      else if (cloudNode.value) cloud = true;
    }
    const extras = {
      ...(cloud !== undefined && { cloud }),
      ...(corrections !== undefined && { corrections }),
      ...(triggers !== undefined && { declenche: triggers.rules }),
      ...(subjectContext !== undefined && { subjectContext }),
      ...(activeSubjectsContext !== undefined && { activeSubjectsContext }),
      ...(followupSubjectsContext !== undefined && { followupSubjectsContext }),
      ...(agent !== undefined && { agent }),
      ...(provides !== undefined && { provides }),
      ...(skillArgs !== undefined && { skillArgs }),
      ...(addDirs.length > 0 && { addDirs }),
      ...(proposableTools.length > 0 && { proposableTools }),
      ...(prepare !== undefined && { prepare }),
      ...(mcp !== undefined && { mcp }),
      ...(hooks !== undefined && { hooks }),
      ...(settingSources !== undefined && { settingSources }),
    };
    if (sources.length !== 1) {
      fail('prompt', 'déclarer exactement un de prompt, prompt_file, skill ou skill_file');
    } else if (sources[0] === 'prompt') {
      const prompt = text('prompt', true);
      if (prompt !== undefined) {
        checkPlaceholders('prompt', prompt, node('prompt'));
        checkQuestionsPlaceholder('prompt', prompt, node('prompt'));
        action = { ...base, runner, prompt, ...extras };
      }
    } else if (sources[0] === 'skill') {
      const skill = text('skill', true);
      if (skill !== undefined) {
        if (!SKILL_NAME_PATTERN.test(skill)) {
          fail('skill', `nom de skill invalide « ${skill} » (minuscules, chiffres, - et _ ; « plugin:skill » pour un skill de plugin)`, node('skill'));
        } else action = { ...base, runner, skill, ...extras };
      }
    } else if (sources[0] === 'skill_file') {
      // Le corps du SKILL.md n'est pas un gabarit : aucun {{nom}} n'y est vérifié ni substitué.
      const skillFile = existingFile('skill_file', true);
      if (skillFile !== undefined) action = { ...base, runner, skillFile, ...extras };
    } else {
      const promptFile = existingFile('prompt_file', true);
      if (promptFile !== undefined) {
        let content: string | undefined;
        try {
          content = ctx.read(promptFile);
        } catch (error) {
          const code = (error as NodeJS.ErrnoException).code ?? (error as Error).message;
          fail('prompt_file', `lecture impossible de ${promptFile} : ${code}`, node('prompt_file'));
        }
        if (content !== undefined) {
          checkPlaceholders('prompt_file', content, node('prompt_file'));
          action = { ...base, runner, promptFile, ...extras };
        }
      }
    }
  } else if (runner === 'script') {
    const command = existingFile('command', true);
    const args = list('args');
    for (const arg of args) checkPlaceholders('args', arg, node('args'));
    if (command !== undefined) action = { ...base, runner, command, args };
  } else if (runner === 'cloud-trigger') {
    const triggerId = text('trigger_id', true);
    if (triggerId !== undefined) action = { ...base, runner, triggerId };
  }

  // Une action `cloud: true` inéligible est écartée avec sa raison (R191, R4).
  if (errors.length === 0 && action?.runner === 'claude' && action.cloud === true) {
    const problem = cloudProblem(action);
    if (problem !== null) fail('cloud', `inéligible au cloud : ${problem}`, node('cloud'));
  }
  if (errors.length > 0 || action === undefined) {
    ctx.errors.push(...errors);
    return;
  }

  const previous = ctx.declared.get(action.id);
  if (previous) {
    ctx.errors.push({
      file, line: start, field: 'id',
      message: `id « ${action.id} » déjà déclaré en ${previous.file}:${previous.line} ; cette déclaration est ignorée`,
    });
    return;
  }
  if (action.runner === 'claude' && action.provides !== undefined && action.provides !== 'brouillon') {
    const provider = ctx.providers.get(action.provides);
    if (provider) {
      ctx.errors.push({
        file, line: lineOf(node('fournit'), start), field: 'fournit',
        message: `rôle « ${action.provides} » déjà fourni par ${provider.id} en ${provider.source.file}:${provider.source.line} ; cette action est ignorée`,
      });
      return;
    }
    ctx.providers.set(action.provides, { id: action.id, source: action.source });
  }
  // Suggestions du fournisseur (#222, ADR-0064) : lues une fois l'action acceptée ; une sous-clé fautive est ignorée seule,
  // avec un avertissement, et l'action charge sans elle (D449). Sans `suggestion:`, l'action reste identique à l'octet.
  const suggestionNode = node('suggestion');
  if (suggestionNode !== undefined) {
    let raw: unknown;
    try {
      raw = (suggestionNode as { toJSON?: () => unknown }).toJSON?.() ?? (isScalar(suggestionNode) ? suggestionNode.value : undefined);
    } catch {
      raw = Symbol('illisible');
    }
    const read = readSuggestion(raw, action);
    for (const issue of read.issues) ctx.warnings.push({ file, line: lineOf(suggestionNode, start), field: issue.field, message: issue.message });
    if (read.suggestion !== undefined) action = { ...action, suggestion: read.suggestion };
  }
  ctx.declared.set(action.id, action.source);
  ctx.actions.push(action);
  if (action.runner === 'claude' && action.declenche !== undefined) {
    ctx.triggerRefs.push({
      id: action.id, rules: action.declenche, lines: seqLines(node('declenche'), lineOf, start), promptRefs,
      at: { file, line: lineOf(node('declenche'), start), field: 'declenche', message: '' },
    });
  }
  if (descriptionIssue !== undefined) ctx.errors.push(descriptionIssue);
  ctx.errors.push(...detailsIssues);
  for (const ref of promptRefs) ref.valid = true;
  if (action.stateOf !== undefined) {
    ctx.stateRefs.push({
      id: action.id, target: action.stateOf,
      at: { file, line: lineOf(node('state_of'), start), field: 'state_of', message: '' },
    });
  }
}

const PREPARE_KEYS = new Set(['command', 'args', 'preamble_file', 'timeout', 'success_codes', 'expect']);

/**
 * Bloc `prepare` d'une action claude (ADR-0019) : `command` (script .ps1 ou .exe du fournisseur, relatif au manifeste,
 * signé et surveillé comme une `command` de script), `args` (textes littéraux, seul jeton `{{prepare_dir}}`),
 * `preamble_file` (signé, surveillé, compté comme consigne déclarée pour la dérive), `timeout` (10 min par défaut,
 * 1 h au plus), `success_codes` (entiers 0 à 255, [0] par défaut), `expect` (fichier attendu dans le dossier préparé).
 */
function readPrepare(
  value: unknown,
  manifest: ManifestInfo,
  ctx: Context,
  fail: (field: string, message: string, node?: unknown) => void,
  promptRefs: PromptRef[],
): PrepareStep | undefined {
  const { file, dir, lineOf } = manifest;
  if (!isMap(value)) {
    fail('prepare', 'doit être un objet { command, args, preamble_file, timeout, success_codes, expect }', value);
    return undefined;
  }
  for (const pair of value.items) {
    const key = keyOf(pair);
    if (!PREPARE_KEYS.has(key)) ctx.warnings.push({ file, line: lineOf(pair.key, 0), field: `prepare.${key}`, message: 'champ inconnu, ignoré' });
  }
  let ok = true;
  const bad = (key: string, message: string, at: unknown) => {
    fail(`prepare.${key}`, message, at);
    ok = false;
  };
  const textOf = (key: string): { value: string; node: unknown } | undefined => {
    const item: unknown = value.get(key, true);
    if (item === undefined || (isScalar(item) && item.value === null)) return undefined;
    if (isScalar(item) && (typeof item.value === 'string' || typeof item.value === 'number') && String(item.value).trim()) {
      return { value: String(item.value).trim(), node: item };
    }
    bad(key, 'doit être un texte non vide', item);
    return undefined;
  };
  /** Fichier référencé : signé et surveillé même introuvable (ADR-0013). */
  const referenced = (key: string, entry: { value: string; node: unknown }): string | undefined => {
    const resolved = path.resolve(dir, entry.value);
    const signature = watch(ctx, resolved);
    if (signature.state === 'absent' || (signature.state === 'error' && signature.code === 'EISDIR')) {
      bad(key, `fichier introuvable : ${resolved}`, entry.node);
      return undefined;
    }
    if (signature.state === 'error') {
      bad(key, `lecture impossible de ${resolved} : ${signature.code}`, entry.node);
      return undefined;
    }
    return resolved;
  };

  // Le préambule compte comme consigne déclarée pour la dérive, même si le reste du bloc est faux (comme prompt_file).
  const preambleEntry = textOf('preamble_file');
  if (preambleEntry !== undefined) {
    const ref: PromptRef = { path: path.resolve(dir, preambleEntry.value), source: { file, line: lineOf(value, 0) }, valid: false };
    promptRefs.push(ref);
    ctx.promptRefs.push(ref);
  }
  const preambleFile = preambleEntry === undefined ? undefined : referenced('preamble_file', preambleEntry);

  const commandEntry = textOf('command');
  let command: string | undefined;
  if (commandEntry === undefined) {
    if (value.get('command', true) === undefined) bad('command', 'champ requis absent', value);
  } else if (isDeviceOrNetworkPath(commandEntry.value)) {
    bad('command', `chemin refusé (appareil ou réseau) : ${commandEntry.value}`, commandEntry.node);
  } else {
    command = referenced('command', commandEntry);
    if (command !== undefined && !isPrepareCommandExtension(command)) {
      bad('command', `extension « ${path.extname(command) || '(aucune)'} » non gérée (attendu : .ps1 ou .exe)`, commandEntry.node);
      command = undefined;
    }
  }

  const args: string[] = [];
  const argsNode: unknown = value.get('args', true);
  if (argsNode !== undefined && !(isScalar(argsNode) && argsNode.value === null)) {
    if (!isSeq(argsNode)) bad('args', 'doit être une liste de textes', argsNode);
    else {
      for (const item of argsNode.items) {
        if (!isScalar(item) || (typeof item.value !== 'string' && typeof item.value !== 'number')) {
          bad('args', 'chaque élément doit être un texte', item);
          continue;
        }
        const arg = String(item.value);
        const problem = prepareArgProblem(arg);
        if (problem) bad('args', `« ${arg.slice(0, 80)} » : ${problem}`, item);
        else args.push(arg);
      }
      if (argsNode.items.length > PREPARE_MAX_ARGS) bad('args', `${argsNode.items.length} arguments, ${PREPARE_MAX_ARGS} au plus`, argsNode);
    }
  }

  let timeoutMs = PREPARE_DEFAULT_TIMEOUT_MS;
  const timeoutEntry = textOf('timeout');
  if (timeoutEntry !== undefined) {
    const parsed = parseDuration(timeoutEntry.value);
    if (parsed === null) bad('timeout', `durée illisible « ${timeoutEntry.value} » (exemples : 90s, 10m)`, timeoutEntry.node);
    else if (!isPrepareTimeoutMs(parsed)) bad('timeout', `« ${timeoutEntry.value} » : 1h au plus`, timeoutEntry.node);
    else timeoutMs = parsed;
  }

  let successCodes = [0];
  const codesNode: unknown = value.get('success_codes', true);
  if (codesNode !== undefined && !(isScalar(codesNode) && codesNode.value === null)) {
    const codes: number[] = [];
    if (!isSeq(codesNode) || codesNode.items.length === 0 || codesNode.items.length > PREPARE_MAX_SUCCESS_CODES) {
      bad('success_codes', `liste de 1 à ${PREPARE_MAX_SUCCESS_CODES} codes de sortie attendue`, codesNode);
    } else {
      for (const item of codesNode.items) {
        if (isScalar(item) && isExitCode(item.value)) {
          if (!codes.includes(item.value)) codes.push(item.value);
        } else bad('success_codes', 'chaque code est un entier de 0 à 255', item);
      }
      successCodes = codes;
    }
  }

  const expectEntry = textOf('expect');
  if (expectEntry !== undefined) {
    const problem = prepareExpectProblem(expectEntry.value);
    if (problem) bad('expect', problem, expectEntry.node);
  }

  if (!ok || command === undefined) return undefined;
  return {
    command, args, timeoutMs, successCodes,
    ...(preambleFile !== undefined && { preambleFile }),
    ...(expectEntry !== undefined && { expect: expectEntry.value }),
  };
}

/** url : http(s) seulement, sans identifiants (la valeur est affichée et ouverte telle quelle par le dashboard). */
function readUrl(
  value: string | undefined,
  fail: (field: string, message: string, node?: unknown) => void,
  at: unknown,
): string | undefined {
  if (value === undefined) return undefined;
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    fail('url', `adresse illisible « ${value} » (attendu : https://…)`, at);
    return undefined;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    fail('url', `protocole « ${parsed.protocol} » refusé (http: ou https: seulement)`, at);
    return undefined;
  }
  if (parsed.username !== '' || parsed.password !== '') {
    fail('url', 'identifiants dans l\'adresse (user:pass@) refusés', at);
    return undefined;
  }
  return value;
}

/**
 * add_dirs : dossiers autorisés en plus du cwd (`--add-dir`). Chaque entrée est un chemin littéral, résolu depuis le
 * dossier du manifeste, ou exactement `{{param}}` où `param` est un paramètre déclaré de type path. Toute autre forme
 * est une erreur : un dossier ne se compose pas à partir d'un texte saisi. L'existence est vérifiée au lancement
 * (le dossier d'un paramètre n'est connu que là) ; une racine de volume est refusée dès ici.
 */
function readAddDirs(
  value: unknown,
  dir: string,
  params: readonly ActionParam[],
  fail: (field: string, message: string, node?: unknown) => void,
): string[] {
  if (value === undefined || (isScalar(value) && value.value === null)) return [];
  if (!isSeq(value)) {
    fail('add_dirs', 'doit être une liste de dossiers', value);
    return [];
  }
  const result: string[] = [];
  for (const item of value.items) {
    if (!isScalar(item) || typeof item.value !== 'string') {
      fail('add_dirs', 'chaque élément doit être un chemin ou {{paramètre}}', item);
      continue;
    }
    const entry = item.value.trim();
    if (entry === '') {
      fail('add_dirs', 'entrée vide', item);
      continue;
    }
    const sole = SOLE_PLACEHOLDER.exec(entry);
    if (sole) {
      const param = params.find((candidate) => candidate.name === sole[1]);
      if (!param) fail('add_dirs', `{{${sole[1]}}} ne correspond à aucun paramètre déclaré`, item);
      else if (param.type !== 'path') fail('add_dirs', `{{${sole[1]}}} : le paramètre doit être de type path (type ${param.type})`, item);
      else result.push(`{{${sole[1]}}}`);
      continue;
    }
    if (entry.includes('{{') || entry.includes('}}')) {
      fail('add_dirs', `« ${entry} » : un dossier est soit un chemin, soit {{paramètre}} seul, jamais un mélange`, item);
      continue;
    }
    // Un chemin d'appareil (\\?\UNC\localhost\C$) a une « racine » différente de lui-même : refusé avant le calcul de racine.
    if (DEVICE_PATH_PATTERN.test(entry)) {
      fail('add_dirs', `dossier refusé (préfixe de chemin d’appareil) : ${entry}`, item);
      continue;
    }
    const resolved = path.resolve(dir, entry);
    if (path.parse(resolved).root === resolved) {
      fail('add_dirs', `dossier refusé (racine de volume) : ${resolved}`, item);
      continue;
    }
    result.push(resolved);
  }
  return result;
}

function readParams(
  value: unknown,
  dir: string,
  fail: (field: string, message: string, node?: unknown) => void,
): ActionParam[] {
  if (value === undefined || (isScalar(value) && value.value === null)) return [];
  if (!isSeq(value)) {
    fail('params', 'doit être une liste', value);
    return [];
  }
  const params: ActionParam[] = [];
  const seen = new Set<string>();
  for (const item of value.items) {
    if (!isMap(item)) {
      fail('params', 'chaque paramètre doit être un objet { name, type, required, default }', item);
      continue;
    }
    for (const pair of item.items) {
      const key = keyOf(pair);
      if (!PARAM_KEYS.has(key)) fail(`params.${key}`, 'champ de paramètre inconnu', pair.key);
    }
    const nameNode = item.get('name', true);
    const name = isScalar(nameNode) && typeof nameNode.value === 'string' ? nameNode.value : undefined;
    if (name === undefined || !PARAM_NAME_PATTERN.test(name)) {
      fail('params.name', 'nom requis : lettres, chiffres et _', nameNode ?? item);
      continue;
    }
    if (seen.has(name)) {
      fail('params.name', `paramètre « ${name} » déclaré deux fois`, nameNode);
      continue;
    }
    if ((RESERVED_PARAMS as readonly string[]).includes(name)) {
      fail('params.name', `« ${name} » est un nom réservé (variable {{${name}}} fournie par iZy OS)`, nameNode);
      continue;
    }
    if ((CLI_FLAG_NAMES as readonly string[]).includes(name)) {
      fail('params.name', `« ${name} » est un nom réservé par le CLI (--${name})`, nameNode);
      continue;
    }
    seen.add(name);

    const typeNode = item.get('type', true);
    let type: ParamType = 'string';
    if (typeNode !== undefined) {
      if (isScalar(typeNode) && (PARAM_TYPES as readonly unknown[]).includes(typeNode.value)) type = typeNode.value as ParamType;
      else fail('params.type', `type attendu : ${PARAM_TYPES.join(', ')}`, typeNode);
    }

    const requiredNode = item.get('required', true);
    let required = false;
    if (requiredNode !== undefined) {
      if (isScalar(requiredNode) && typeof requiredNode.value === 'boolean') required = requiredNode.value;
      else fail('params.required', 'doit valoir true ou false', requiredNode);
    }

    const defaultNode = item.get('default', true);
    let defaultValue: string | undefined;
    if (defaultNode !== undefined) {
      if (isScalar(defaultNode) && defaultNode.value !== null && typeof defaultNode.value !== 'object') {
        defaultValue = String(defaultNode.value);
      } else {
        fail('params.default', 'doit être une valeur simple', defaultNode);
      }
    }
    // Défaut d'un paramètre path : résolu depuis le dossier du manifeste, comme les autres chemins d'un manifeste (sinon
    // un défaut relatif ferait échouer chaque lancement sans la valeur : « chemin non absolu »).
    if (type === 'path' && defaultValue !== undefined && defaultValue.trim() !== '') defaultValue = path.resolve(dir, defaultValue);
    if (required && defaultValue !== undefined) {
      fail('params.default', `« ${name} » est required : un default n'a pas de sens`, defaultNode);
    }
    // Paramètre questions (ADR-0031) : requis, sans valeur par défaut ni motif ; il ne se saisit pas, l'envoi le compose.
    if (type === 'questions') {
      if (!required) fail('params.required', `« ${name} » (type questions) doit être required: true`, requiredNode ?? item);
      if (defaultNode !== undefined) fail('params.default', `« ${name} » (type questions) n'a pas de default : l'envoi le compose`, defaultNode);
    }

    // pattern : motif de la valeur entière (types string et text) ; un default non vide doit le respecter.
    const patternNode = item.get('pattern', true);
    let pattern: string | undefined;
    if (patternNode !== undefined) {
      if (!isScalar(patternNode) || typeof patternNode.value !== 'string' || patternNode.value === '') {
        fail('params.pattern', 'doit être un texte non vide (expression régulière)', patternNode);
      } else if (type === 'path' || type === 'questions') {
        fail('params.pattern', 'permis seulement pour les types string et text', patternNode);
      } else if (patternNode.value.length > MAX_PARAM_PATTERN_LENGTH) {
        fail('params.pattern', `${patternNode.value.length} caractères, ${MAX_PARAM_PATTERN_LENGTH} au plus`, patternNode);
      } else {
        let compiled: RegExp | undefined;
        try {
          compiled = paramPatternRegExp(patternNode.value);
        } catch (error) {
          fail('params.pattern', `expression régulière invalide « ${patternNode.value} » : ${(error as Error).message}`, patternNode);
        }
        if (compiled) {
          pattern = patternNode.value;
          if (defaultValue !== undefined && defaultValue !== '' && !compiled.test(defaultValue)) {
            fail('params.default', `« ${defaultValue} » ne respecte pas le motif ${pattern}`, defaultNode);
          }
        }
      }
    }

    // from_subject (#119) : source que le sujet du lanceur fournit au paramètre ; types string et text seulement.
    const sourceNode = item.get('from_subject', true);
    let fromSubject: ParamSubjectSource | undefined;
    if (sourceNode !== undefined) {
      if (!isScalar(sourceNode) || !(PARAM_SUBJECT_SOURCES as readonly unknown[]).includes(sourceNode.value)) {
        fail('params.from_subject', `valeur attendue : ${PARAM_SUBJECT_SOURCES.join(', ')}`, sourceNode);
      } else if (type !== 'string' && type !== 'text') {
        fail('params.from_subject', 'permis seulement pour les types string et text', sourceNode);
      } else {
        fromSubject = sourceNode.value as ParamSubjectSource;
      }
    }

    params.push({
      name, type, required,
      ...(defaultValue !== undefined && { default: defaultValue }),
      ...(pattern !== undefined && { pattern }),
      ...(fromSubject !== undefined && { fromSubject }),
    });
  }
  return params;
}
