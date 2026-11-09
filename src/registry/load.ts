// Chargement du registre des actions : actions.yaml racine et manifestes inclus.
// Ne lève jamais d'exception : un manifeste fautif n'invalide que ses propres actions (R4).

import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { LineCounter, isMap, isScalar, isSeq, parseDocument } from 'yaml';
import type { Pair, YAMLMap } from 'yaml';
import { TECHNICAL_STATES, VERDICTS } from '../runs/status.ts';
import { DEFAULT_TIMEOUT_MS, parseDuration } from './duration.ts';
import {
  CLI_FLAG_NAMES,
  ID_PATTERN,
  LEGACY_JOURNAL_FORMATS,
  MAX_SCHEDULE_LENGTH,
  PARAM_NAME_PATTERN,
  PARAM_TYPES,
  PLACEHOLDER_PATTERN,
  RESERVED_PARAMS,
  RUNNERS,
} from './schema.ts';
import type {
  Action,
  ActionParam,
  LegacyJournal,
  ParamType,
  Registry,
  RegistryIssue,
  RunnerKind,
  SourceLocation,
} from './schema.ts';

const MANIFEST_KEYS = new Set(['provider', 'include', 'actions', 'legacy_journal']);
const LEGACY_KEYS = new Set(['provider', 'file', 'format', 'actions', 'statuses']);
const COMMON_KEYS = [
  'id', 'label', 'runner', 'cwd', 'params', 'timeout',
  'allowedTools', 'outputs', 'model', 'gain_minutes', 'url', 'schedule', 'state_of',
];
const RUNNER_KEYS: Record<RunnerKind, string[]> = {
  claude: ['prompt', 'prompt_file'],
  script: ['command', 'args'],
  'cloud-trigger': ['trigger_id'],
};
const PARAM_KEYS = new Set(['name', 'type', 'required', 'default']);

interface Context {
  actions: Action[];
  legacyJournals: LegacyJournal[];
  errors: RegistryIssue[];
  warnings: RegistryIssue[];
  /** Première déclaration de chaque id, pour signaler les doublons. */
  declared: Map<string, SourceLocation>;
  /** Ids d'action cités par un `legacy_journal`, vérifiés une fois tout le registre chargé. */
  legacyRefs: { id: string; at: RegistryIssue }[];
  /** Cibles de `state_of`, vérifiées une fois tout le registre chargé (la cible peut venir d'un autre manifeste). */
  stateRefs: { id: string; target: string; at: RegistryIssue }[];
}

/** Charge le registre à partir du fichier racine. */
export function loadRegistry(rootFile: string): Registry {
  const ctx: Context = { actions: [], legacyJournals: [], errors: [], warnings: [], declared: new Map(), legacyRefs: [], stateRefs: [] };
  loadManifest(path.resolve(rootFile), [], ctx);
  for (const ref of ctx.legacyRefs) {
    if (!ctx.declared.has(ref.id)) ctx.warnings.push({ ...ref.at, message: `action « ${ref.id} » absente du registre` });
  }
  checkStateRefs(ctx);
  return { actions: ctx.actions, legacyJournals: ctx.legacyJournals, errors: ctx.errors, warnings: ctx.warnings };
}

/** state_of : la cible doit être une autre action cloud-trigger du registre ; une cible visée deux fois est signalée. */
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

function identity(file: string): string {
  return process.platform === 'win32' ? file.toLowerCase() : file;
}

function loadManifest(file: string, stack: string[], ctx: Context, includedFrom?: SourceLocation): void {
  const where = includedFrom ?? { file, line: 0 };
  if (stack.includes(identity(file))) {
    ctx.errors.push({ ...where, field: 'include', message: `cycle d'include : ${file} s'inclut lui-même` });
    return;
  }
  if (!existsSync(file) || !statSync(file).isFile()) {
    ctx.errors.push({ ...where, field: includedFrom ? 'include' : undefined, message: `manifeste introuvable : ${file}` });
    return;
  }

  let text: string;
  try {
    text = readFileSync(file, 'utf8');
  } catch (error) {
    ctx.errors.push({ ...where, message: `lecture impossible de ${file} : ${(error as Error).message}` });
    return;
  }

  const lineCounter = new LineCounter();
  const doc = parseDocument(text, { lineCounter });
  if (doc.errors.length > 0) {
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

  const dir = path.dirname(file);
  const legacyNode = root.get('legacy_journal', true);
  if (legacyNode !== undefined) {
    const keyNode = root.items.find((pair) => keyOf(pair) === 'legacy_journal')?.key;
    readLegacyJournal(legacyNode, { file, dir, provider, lineOf }, ctx, lineOf(keyNode, 0));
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
          loadManifest(path.resolve(dir, item.value), nextStack, ctx, { file, line: lineOf(item) });
        } else {
          ctx.errors.push({ file, line: lineOf(item), field: 'include', message: 'chaque élément doit être un chemin' });
        }
      }
    }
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
    readAction(item, { file, dir, provider, lineOf }, ctx);
  }
}

const LEGACY_STATUSES: readonly string[] = [...VERDICTS, ...TECHNICAL_STATES];

/** Bloc `legacy_journal` (R17) : un bloc invalide ne touche pas aux actions du manifeste. */
function readLegacyJournal(node: unknown, manifest: ManifestInfo, ctx: Context, keyLine: number): void {
  const { file, dir, provider, lineOf } = manifest;
  const errors: RegistryIssue[] = [];
  const fail = (field: string, message: string, at: unknown) => {
    errors.push({ file, line: lineOf(at, 0), field: `legacy_journal.${field}`, message });
  };
  if (!isMap(node)) {
    ctx.errors.push({ file, line: lineOf(node, 0), field: 'legacy_journal', message: 'doit être un objet (file, format, actions, statuses)' });
    return;
  }
  for (const pair of node.items) {
    const key = keyOf(pair);
    if (!LEGACY_KEYS.has(key)) {
      ctx.warnings.push({ file, line: lineOf(pair.key, 0), field: `legacy_journal.${key}`, message: 'champ inconnu, ignoré' });
    }
  }
  const textOf = (key: string, required: boolean): { value: string; node: unknown } | undefined => {
    const value: unknown = node.get(key, true);
    if (value === undefined || (isScalar(value) && value.value === null)) {
      if (required) fail(key, 'champ requis absent', node);
      return undefined;
    }
    if (isScalar(value) && typeof value.value === 'string' && value.value.trim()) return { value: value.value.trim(), node: value };
    fail(key, 'doit être un texte non vide', value);
    return undefined;
  };

  const providerField = textOf('provider', false);
  const file_ = textOf('file', true);
  const formatField = textOf('format', true);
  if (formatField && !(LEGACY_JOURNAL_FORMATS as readonly string[]).includes(formatField.value)) {
    fail('format', `format inconnu « ${formatField.value} » (attendu : ${LEGACY_JOURNAL_FORMATS.join(', ')})`, formatField.node);
  }

  const readTable = (key: string, check: (value: string, at: unknown) => void): Record<string, string> => {
    const table: Record<string, string> = {};
    const value: unknown = node.get(key, true);
    if (value === undefined || (isScalar(value) && value.value === null)) return table;
    if (!isMap(value)) {
      fail(key, 'doit être un objet texte → texte', value);
      return table;
    }
    for (const pair of value.items) {
      const name = keyOf(pair);
      const target: unknown = pair.value;
      if (isScalar(target) && typeof target.value === 'string' && target.value.trim()) {
        const text = target.value.trim();
        check(text, target);
        // defineProperty : une clé `__proto__` reste une entrée ordinaire de la table.
        Object.defineProperty(table, name, { value: text, enumerable: true, writable: true, configurable: true });
      } else {
        fail(key, `la valeur de « ${name} » doit être un texte`, target ?? pair.key);
      }
    }
    return table;
  };
  const actions = readTable('actions', (value, at) => {
    if (!ID_PATTERN.test(value)) fail('actions', `id d'action « ${value} » : minuscules, chiffres et tirets seulement`, at);
    else ctx.legacyRefs.push({ id: value, at: { file, line: lineOf(at, 0), field: 'legacy_journal.actions', message: '' } });
  });
  const statuses = readTable('statuses', (value, at) => {
    if (!LEGACY_STATUSES.includes(value)) {
      fail('statuses', `statut « ${value} » hors ADR-0005 (attendu : ${LEGACY_STATUSES.join(', ')})`, at);
    }
  });

  if (errors.length > 0 || !file_ || !formatField) {
    // Les références d'actions d'un bloc rejeté ne sont pas à vérifier.
    ctx.legacyRefs = ctx.legacyRefs.filter((ref) => !(ref.at.file === file && Object.values(actions).includes(ref.id)));
    ctx.errors.push(...errors);
    return;
  }
  ctx.legacyJournals.push({
    provider: providerField?.value ?? provider,
    file: path.resolve(dir, file_.value),
    format: formatField.value as LegacyJournal['format'],
    actions,
    statuses,
    source: { file, line: keyLine },
  });
}

function defaultProvider(file: string): string {
  const parent = path.dirname(file);
  return path.basename(parent) === '.agenticos' ? path.basename(path.dirname(parent)) : 'AgenticOS';
}

function keyOf(pair: Pair): string {
  return isScalar(pair.key) ? String(pair.key.value) : String(pair.key);
}

interface ManifestInfo {
  file: string;
  dir: string;
  provider: string;
  lineOf: (node: unknown, fallback?: number) => number;
}

function readAction(map: YAMLMap, manifest: ManifestInfo, ctx: Context): void {
  const { file, dir, provider, lineOf } = manifest;
  const start = lineOf(map, 0);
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
  const existingFile = (key: string, required: boolean): string | undefined => {
    const value = text(key, required);
    if (value === undefined) return undefined;
    const resolved = path.resolve(dir, value);
    if (!existsSync(resolved) || !statSync(resolved).isFile()) {
      fail(key, `fichier introuvable : ${resolved}`, node(key));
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

  const params = readParams(node('params'), fail);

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

  const stateOf = text('state_of', false);
  if (stateOf !== undefined && !ID_PATTERN.test(stateOf)) fail('state_of', 'id d\'action attendu : minuscules, chiffres et tirets seulement', node('state_of'));
  const stateOfOk = stateOf !== undefined && ID_PATTERN.test(stateOf);

  const paramNames = new Set(params.map((param) => param.name));
  const checkPlaceholders = (field: string, content: string, at: unknown) => {
    for (const match of content.matchAll(PLACEHOLDER_PATTERN)) {
      if (!paramNames.has(match[1]) && !(RESERVED_PARAMS as readonly string[]).includes(match[1])) fail(field, `{{${match[1]}}} ne correspond à aucun paramètre déclaré`, at);
    }
  };

  let action: Action | undefined;
  const base = {
    id: id ?? '', label: label ?? '', provider, cwd, params, timeoutMs, allowedTools, outputs,
    ...(model !== undefined && { model }),
    ...(gainMinutes !== undefined && { gainMinutes }),
    ...(url !== undefined && { url }),
    ...(scheduleOk && { schedule }),
    ...(stateOfOk && { stateOf }),
    source: { file, line: start },
  };

  if (runner === 'claude') {
    const hasPrompt = node('prompt') !== undefined;
    const hasPromptFile = node('prompt_file') !== undefined;
    if (hasPrompt === hasPromptFile) {
      fail('prompt', 'déclarer exactement un de prompt ou prompt_file');
    } else if (hasPrompt) {
      const prompt = text('prompt', true);
      if (prompt !== undefined) {
        checkPlaceholders('prompt', prompt, node('prompt'));
        action = { ...base, runner, prompt };
      }
    } else {
      const promptFile = existingFile('prompt_file', true);
      if (promptFile !== undefined) {
        checkPlaceholders('prompt_file', readFileSync(promptFile, 'utf8'), node('prompt_file'));
        action = { ...base, runner, promptFile };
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
  ctx.declared.set(action.id, action.source);
  ctx.actions.push(action);
  if (action.stateOf !== undefined) {
    ctx.stateRefs.push({
      id: action.id, target: action.stateOf,
      at: { file, line: lineOf(node('state_of'), start), field: 'state_of', message: '' },
    });
  }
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

function readParams(
  value: unknown,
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
      fail('params.name', `« ${name} » est un nom réservé (variable {{${name}}} fournie par AgenticOS)`, nameNode);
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
    if (required && defaultValue !== undefined) {
      fail('params.default', `« ${name} » est required : un default n'a pas de sens`, defaultNode);
    }

    params.push({ name, type, required, ...(defaultValue !== undefined && { default: defaultValue }) });
  }
  return params;
}
