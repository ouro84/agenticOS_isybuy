// Valeurs de poste d'un fournisseur (#221, ADR-0065, D436 à D445) : déclarées dans le manifeste sous `poste:`, réglées
// dans `config.yaml` sous `poste.<fournisseur>.<nom>` (ou par le défaut du manifeste, sous le profil), validées puis
// substituées au chargement. La valeur vient toujours de la configuration de l'utilisateur ou du manifeste, jamais d'un
// run (ADR-0015) : le registre ne contient ensuite que des chaînes concrètes.
//
// Ce module ne lit pas `config.yaml` : le chargeur lui passe la table `poste` et l'accès au disque (signature).

import path from 'node:path';
import { isMap, isScalar, isSeq } from 'yaml';
import type { Pair, YAMLMap } from 'yaml';
import type { FileSignature, OutputRoot } from './schema.ts';

export type StationValueType = 'dossier' | 'fichier';
export const STATION_VALUE_TYPES: readonly StationValueType[] = ['dossier', 'fichier'];

/** Nom d'une valeur : une lettre puis lettres et chiffres (`codeIsybuy`). */
export const STATION_NAME_PATTERN = /^[A-Za-z][A-Za-z0-9]{0,63}$/;
/** Valeur fournie d'office : le dossier du fournisseur (D441). */
export const STATION_PROVIDER_DIR = 'fournisseur';
export const MAX_STATION_VALUES = 32;
/** Plafond des fournisseurs de la clé `poste` de `config.yaml`. */
export const MAX_STATION_PROVIDERS = 32;
export const MAX_STATION_VALUE_LENGTH = 1024;
const MAX_DESCRIPTION_LENGTH = 200;
const DECLARATION_KEYS = new Set(['type', 'description', 'defaut', 'facultative']);

/** Table `poste` de `config.yaml` : fournisseur, puis nom de valeur, vers un texte. */
export type StationConfig = Record<string, Record<string, string>>;

/** Développement des défauts (`%USERPROFILE%`, `%LOCALAPPDATA%`) et plateforme des chemins ; injectable (tests). */
export interface StationEnv {
  home: string;
  localAppData: string;
  platform: NodeJS.Platform;
}

/** Déclarations lues ; `broken` : bloc refusé en entier (pas une table, trop de valeurs), la faute est au manifeste. */
export interface StationDeclarations {
  declared: Map<string, StationDeclaration>;
  broken: boolean;
}

export interface StationDeclaration {
  name: string;
  type: StationValueType;
  description?: string;
  /** Défaut tel qu'écrit (`%LOCALAPPDATA%\…`), développé à la résolution. */
  defaut?: string;
  /**
   * Valeur facultative (#231, D475) : non réglée, ou défaut introuvable, l'entrée d'`add_dirs` ou la règle d'`allowedTools`
   * qui la cite tombe sans erreur (D476) ; citée dans un autre champ, l'action est refusée sur tout poste (D477).
   */
  facultative?: true;
}

/** `omitted` : facultative non réglée (D476), qui fait tomber l'entrée plutôt que refuser l'action. */
/** `pending` : valeur pas encore en place (requise non réglée, chemin introuvable), à mettre en place par l'installation (#227). */
type Resolved = { ok: true; path: string } | { ok: false; problem: string; omitted?: true; pending?: true };

/** Portée d'un manifeste chargé hors include : ses déclarations, son dossier, les valeurs réglées de son fournisseur. */
export interface StationScope {
  provider: string;
  providerDir: string;
  declared: Map<string, StationDeclaration>;
  configured: Record<string, string> | undefined;
  env: StationEnv;
  /** Signe un chemin (ADR-0013) : un dossier créé ou un fichier installé relit le registre. */
  sign: (file: string) => FileSignature;
  /**
   * Genre réel du chemin : la signature range tout non-fichier (appareil, tube nommé) avec les dossiers ; seul un vrai
   * dossier part en `--add-dir` ou dans une règle.
   */
  kind: (file: string) => 'dossier' | 'fichier' | 'autre' | 'absent';
  cache: Map<string, Resolved>;
  /**
   * Dossiers de l'OS (#51, ADR-0066, D491) : `{{os.runs}}` et `{{os.sujets}}`, tirés de la configuration d'iZy OS par le
   * chargeur, jamais d'un run. Absent (registre isolé, tests) : toute référence `{{os.…}}` est refusée.
   */
  os?: OsDirs;
}

/** Dossiers que l'OS offre aux manifestes (D491). */
export interface OsDirs {
  runs: string;
  sujets: string;
}
export const OS_VALUE_NAMES: readonly (keyof OsDirs)[] = ['runs', 'sujets'];

/** Référence `{{poste.nom}}` ou `{{os.nom}}` (D491) ; espace et nom capturés tels quels pour signaler un nom refusé. */
const REFERENCE = /\{\{\s*(poste|os)\.([^{}\s]*)\s*\}\}/g;
/** Présence d'une référence, même mal formée. */
const ANY_REFERENCE = /\{\{\s*(?:poste|os)\./;
/** Référence qui ouvre un champ de chemin, suivie de son suffixe. */
const PATH_REFERENCE = /^\{\{\s*(poste|os)\.([^{}\s]*)\s*\}\}(.*)$/s;
/**
 * Caractères qui changeraient le sens d'une règle d'outil ou d'un motif. claude découpe `--allowedTools` sur les espaces
 * et les virgules hors parenthèses : une parenthèse ou une virgule dans une valeur pourrait fermer la règle et en ouvrir
 * une autre (`C:\a) Edit(//c/**`).
 */
const FORBIDDEN_CHARS = /["*?<>|{}[\](),]/;
/**
 * Règle `Outil(…)` où une référence est permise : une seule paire de parenthèses, sans parenthèse intérieure, rien
 * après. Hors d'elle (`Read(a) {{poste.x}} Edit(b)`), une valeur à espace deviendrait un nom d'outil (`Bash` seul).
 */
const STRICT_RULE = /^\s*[A-Za-z][A-Za-z0-9_-]*\s*\([^()]*\)\s*$/;
/** Nom d'outil de la règle, avant sa parenthèse. */
const RULE_HEAD = /^\s*[A-Za-z][A-Za-z0-9_-]*\s*\(/;
const CONTROL = /[\p{Cc}\p{Cf}\u2028\u2029]/u;
const DEFAULT_PATTERN = /^%(USERPROFILE|LOCALAPPDATA)%[\\/](.+)$/i;
/** Règles dont le spécificateur est un chemin (motif gitignore de Claude Code : `//` = absolu). */
const PATH_RULE = /^\s*(?:Read|Edit|Write|MultiEdit|NotebookEdit|Glob|Grep)\s*\(/;

export function hasStationReference(text: string): boolean {
  return ANY_REFERENCE.test(text);
}

/** Suffixe relatif (`archives/2026`) : segments non vides, sans `..`, `%`, gabarit ni caractère refusé. */
function relativeProblem(rest: string): string | null {
  const parts = rest.split(/[\\/]/);
  if (parts.some((part) => part === '' || part === '.' || part === '..')) return 'chemin relatif attendu, sans segment vide, . ni ..';
  if (rest.includes('%') || FORBIDDEN_CHARS.test(rest) || CONTROL.test(rest)) return 'caractère refusé (%, guillemet, joker, accolade, crochet, parenthèse, virgule ou contrôle)';
  return null;
}

/**
 * Bloc `poste:` d'un manifeste. Une déclaration fautive est signalée et omise : les actions qui la citent seront refusées.
 */
export function readStationDeclarations(
  value: unknown,
  fail: (at: unknown, message: string) => void,
  warn: (at: unknown, message: string) => void,
): StationDeclarations {
  const declared = new Map<string, StationDeclaration>();
  if (value === undefined || (isScalar(value) && value.value === null)) return { declared, broken: false };
  if (!isMap(value)) {
    fail(value, 'doit être une table : nom de valeur vers { type, description, defaut }');
    return { declared, broken: true };
  }
  if (value.items.length > MAX_STATION_VALUES) {
    fail(value, `${value.items.length} valeurs, ${MAX_STATION_VALUES} au plus`);
    return { declared, broken: true };
  }
  for (const pair of value.items as Pair[]) {
    const name = isScalar(pair.key) ? String(pair.key.value) : '';
    const at = pair.key ?? value;
    if (!STATION_NAME_PATTERN.test(name)) {
      fail(at, `nom « ${name.slice(0, 40)} » refusé : une lettre puis lettres et chiffres`);
      continue;
    }
    if (name === STATION_PROVIDER_DIR) {
      fail(at, `« ${STATION_PROVIDER_DIR} » est réservé : {{poste.${STATION_PROVIDER_DIR}}} vaut d'office le dossier du fournisseur`);
      continue;
    }
    const body = pair.value;
    if (!isMap(body)) {
      fail(body ?? at, `${name} : table { type, description, defaut } attendue`);
      continue;
    }
    for (const item of (body as YAMLMap).items as Pair[]) {
      const key = isScalar(item.key) ? String(item.key.value) : '';
      if (!DECLARATION_KEYS.has(key)) warn(item.key, `${name} : champ « ${key.slice(0, 40)} » inconnu, ignoré`);
    }
    const field = (key: string): { text?: string; node: unknown; bad: boolean } => {
      const node: unknown = (body as YAMLMap).get(key, true);
      if (node === undefined || (isScalar(node) && node.value === null)) return { node, bad: false };
      if (isScalar(node) && typeof node.value === 'string' && node.value.trim()) return { text: node.value.trim(), node, bad: false };
      return { node, bad: true };
    };
    const type = field('type');
    if (type.text === undefined || !(STATION_VALUE_TYPES as readonly string[]).includes(type.text)) {
      fail(type.node ?? body, `${name} : type ${type.text ? `« ${type.text.slice(0, 40)} » inconnu` : 'requis'} (attendu : ${STATION_VALUE_TYPES.join(', ')})`);
      continue;
    }
    const description = field('description');
    if (description.bad || (description.text !== undefined && (description.text.length > MAX_DESCRIPTION_LENGTH || CONTROL.test(description.text)))) {
      fail(description.node, `${name} : description d'une ligne, ${MAX_DESCRIPTION_LENGTH} caractères au plus`);
      continue;
    }
    const defaut = field('defaut');
    if (defaut.bad) {
      fail(defaut.node, `${name} : défaut texte attendu`);
      continue;
    }
    if (defaut.text !== undefined) {
      const match = DEFAULT_PATTERN.exec(defaut.text);
      const problem = match === null ? 'il commence par %USERPROFILE%\\ ou %LOCALAPPDATA%\\' : relativeProblem(match[2]);
      if (problem !== null) {
        fail(defaut.node, `${name} : défaut refusé (${problem})`);
        continue;
      }
    }
    // facultative (#231, D475) : un booléen ; `false` vaut l'absence du champ.
    const facultativeNode: unknown = (body as YAMLMap).get('facultative', true);
    let facultative = false;
    if (facultativeNode !== undefined && !(isScalar(facultativeNode) && facultativeNode.value === null)) {
      if (!isScalar(facultativeNode) || typeof facultativeNode.value !== 'boolean') {
        fail(facultativeNode, `${name} : facultative attend true ou false`);
        continue;
      }
      facultative = facultativeNode.value;
    }
    declared.set(name, {
      name, type: type.text as StationValueType,
      ...(description.text !== undefined && { description: description.text }),
      ...(defaut.text !== undefined && { defaut: defaut.text }),
      ...(facultative && { facultative: true as const }),
    });
  }
  return { declared, broken: false };
}

/** Ce qui refuse une valeur comme chemin absolu (avant tout accès au disque), ou null. */
export function stationPathProblem(value: string, platform: NodeJS.Platform): string | null {
  if (value.length === 0 || value.length > MAX_STATION_VALUE_LENGTH) return `chemin de 1 à ${MAX_STATION_VALUE_LENGTH} caractères attendu`;
  if (CONTROL.test(value)) return 'caractère de contrôle refusé';
  if (FORBIDDEN_CHARS.test(value)) return 'caractère refusé (guillemet, joker, chevron, barre, accolade, crochet, parenthèse ou virgule)';
  const api = platform === 'win32' ? path.win32 : path.posix;
  const absolute = platform === 'win32' ? /^[A-Za-z]:[\\/]/.test(value) : value.startsWith('/') && !value.startsWith('//');
  if (!absolute) return platform === 'win32' ? 'chemin absolu à lettre de lecteur attendu (ni partage réseau, ni préfixe d\'appareil)' : 'chemin absolu attendu';
  const resolved = api.resolve(value);
  if (api.parse(resolved).root === resolved) return 'racine de volume refusée';
  return null;
}

function expandDefault(defaut: string, env: StationEnv): string {
  const match = DEFAULT_PATTERN.exec(defaut)!;
  const api = env.platform === 'win32' ? path.win32 : path.posix;
  const base = match[1].toUpperCase() === 'USERPROFILE' ? env.home : env.localAppData;
  return api.join(base, ...match[2].split(/[\\/]/));
}

/** Valeur d'un nom pour cette portée : chemin résolu et vérifié, ou la raison du refus (gardée en cache). */
export function resolveStationValue(scope: StationScope, name: string): Resolved {
  const known = scope.cache.get(name);
  if (known) return known;
  const result = resolveUncached(scope, name, false);
  scope.cache.set(name, result);
  return result;
}

/**
 * Racine d'un glob d'`outputs` (#250) : une valeur de type dossier, mêmes contrôles qu'une valeur d'`add_dirs`, sauf que
 * le dossier peut manquer (OneDrive pas synchronisé, support pas encore produit) : l'action charge et n'a aucune pièce
 * tant qu'il n'existe pas. Clé de cache propre : la même valeur citée par `add_dirs` reste, elle, refusée si absente.
 */
function resolveOutputRoot(scope: StationScope, name: string): Resolved {
  const key = `outputs.${name}`;
  const known = scope.cache.get(key);
  if (known) return known;
  const declaration = name === STATION_PROVIDER_DIR ? undefined : scope.declared.get(name);
  const result: Resolved = declaration !== undefined && declaration.type !== 'dossier'
    ? { ok: false, problem: `{{poste.${name}}} : un glob d'outputs veut une valeur de type dossier (déclarée : ${declaration.type})` }
    : resolveUncached(scope, name, true);
  scope.cache.set(key, result);
  return result;
}

function resolveUncached(scope: StationScope, name: string, absentFolderOk: boolean): Resolved {
  const api = scope.env.platform === 'win32' ? path.win32 : path.posix;
  if (name === STATION_PROVIDER_DIR) {
    // Même contrôle qu'une valeur réglée : un dossier de fournisseur sous un partage réseau, à la racine d'un disque ou
    // dont le nom porte une parenthèse ne doit pas entrer dans une règle.
    const own = api.resolve(scope.providerDir);
    const problem = stationPathProblem(own, scope.env.platform);
    return problem === null ? { ok: true, path: own } : { ok: false, problem: `{{poste.${STATION_PROVIDER_DIR}}} : dossier du fournisseur refusé (${problem}) : ${own}` };
  }
  if (!STATION_NAME_PATTERN.test(name)) return { ok: false, problem: `{{poste.${name.slice(0, 40)}}} : nom de valeur refusé (une lettre puis lettres et chiffres)` };
  const declaration = scope.declared.get(name);
  if (!declaration) return { ok: false, problem: `{{poste.${name}}} : valeur non déclarée dans le bloc poste: du manifeste` };
  const key = `poste.${scope.provider}.${name}`;
  const kind = declaration.type === 'dossier' ? 'un dossier' : 'un fichier';
  // Propriété propre seulement : un nom comme `constructor` ou `toString` ne lit jamais Object.prototype.
  const configured = scope.configured !== undefined && Object.hasOwn(scope.configured, name) ? scope.configured[name] : undefined;
  const raw = configured ?? (declaration.defaut === undefined ? undefined : expandDefault(declaration.defaut, scope.env));
  if (raw === undefined) {
    if (declaration.facultative) return { ok: false, omitted: true, problem: `{{poste.${name}}} : valeur facultative non réglée` };
    return { ok: false, pending: true, problem: `{{poste.${name}}} : valeur non réglée ; écrire ${key} (chemin d'${kind}) dans config.yaml` };
  }
  const origin = configured !== undefined ? `${key} de config.yaml` : `défaut du manifeste pour ${key}`;
  const fix = configured !== undefined ? `corriger ${key} dans config.yaml` : `régler ${key} dans config.yaml`;
  const problem = stationPathProblem(raw, scope.env.platform);
  if (problem !== null) return { ok: false, problem: `{{poste.${name}}} : ${origin} refusé (${problem}) ; ${fix}` };
  const resolved = api.resolve(raw);
  const signature = scope.sign(resolved);
  const actual = signature.state === 'absent' ? 'absent' : scope.kind(resolved);
  // Facultative dont le défaut est introuvable (D478) : l'outil n'est pas installé, elle vaut « non réglée ». Le chemin
  // reste signé : l'installer à cet endroit relit le registre. Une valeur réglée introuvable reste une erreur.
  if (actual === 'absent' && configured === undefined && declaration.facultative) {
    return { ok: false, omitted: true, problem: `{{poste.${name}}} : valeur facultative non réglée, défaut introuvable : ${resolved}` };
  }
  // Racine d'outputs (#250) : le chemin reste signé, le dossier créé plus tard relit le registre ; seul l'absent passe.
  if (actual === 'absent' && absentFolderOk) return { ok: true, path: resolved };
  if (actual !== declaration.type) {
    const why = actual === 'absent' ? 'introuvable' : signature.state === 'error' && signature.code !== 'EISDIR' ? `illisible (${signature.code})` : `n'est pas ${kind}`;
    return { ok: false, ...(actual === 'absent' && { pending: true as const }), problem: `{{poste.${name}}} : ${origin} ${why} : ${resolved} ; ${fix}` };
  }
  return { ok: true, path: resolved };
}

/** Valeur de l'OS (D491) : un des dossiers fournis par le chargeur, vérifié comme une valeur de poste de type dossier. */
function resolveOsValue(scope: StationScope, name: string): Resolved {
  const key = `os.${name}`;
  const known = scope.cache.get(key);
  if (known) return known;
  const result = resolveOsUncached(scope, name);
  scope.cache.set(key, result);
  return result;
}

function resolveOsUncached(scope: StationScope, name: string): Resolved {
  const label = `{{os.${name.slice(0, 40)}}}`;
  if (!(OS_VALUE_NAMES as readonly string[]).includes(name)) return { ok: false, problem: `${label} : valeur de l'OS inconnue (${OS_VALUE_NAMES.join(', ')})` };
  if (scope.os === undefined) return { ok: false, problem: `${label} : valeur de l'OS indisponible pour ce registre` };
  const api = scope.env.platform === 'win32' ? path.win32 : path.posix;
  const raw = scope.os[name as keyof OsDirs];
  const problem = stationPathProblem(raw, scope.env.platform);
  if (problem !== null) return { ok: false, problem: `${label} : dossier de l'OS refusé (${problem}) : ${raw}` };
  const resolved = api.resolve(raw);
  // Signé comme une valeur de poste (ADR-0013) : le dossier des sujets créé plus tard relit le registre.
  const signature = scope.sign(resolved);
  const actual = signature.state === 'absent' ? 'absent' : scope.kind(resolved);
  // Absent : poste neuf, le dossier naît au premier run ou au premier sujet. L'entrée d'add_dirs ou d'allowedTools tombe
  // comme pour une facultative non réglée (D476) ; ailleurs, l'action est refusée.
  if (actual === 'absent') return { ok: false, omitted: true, problem: `${label} : dossier de l'OS introuvable : ${resolved}` };
  if (actual !== 'dossier') return { ok: false, problem: `${label} : dossier de l'OS qui n'est pas un dossier : ${resolved}` };
  return { ok: true, path: resolved };
}

/** Référence d'un espace (`poste` ou `os`) vers sa valeur. */
function resolveReference(scope: StationScope, space: string, name: string): Resolved {
  return space === 'os' ? resolveOsValue(scope, name) : resolveStationValue(scope, name);
}

/** `C:\dev\x` vers `//c/dev/x` (règle de chemin, motif absolu de Claude Code). */
export function toRulePath(value: string, platform: NodeJS.Platform): string {
  if (platform !== 'win32') return `/${value}`;
  return `//${value[0].toLowerCase()}${value.slice(2).replace(/\\/g, '/')}`;
}

/** `C:\dev\x` vers `C:/dev/x` (règle Bash, argument). */
export function toSlashPath(value: string, platform: NodeJS.Platform): string {
  return platform === 'win32' ? value.replace(/\\/g, '/') : value;
}

/**
 * `text: null` : l'entrée tombe (#231, D476), une facultative citée n'est pas réglée ; `omitted` nomme ces valeurs. Un
 * problème d'une autre référence l'emporte : l'action est refusée.
 */
type Substituted = { ok: true; text: string } | { ok: true; text: null; omitted: string[] } | { ok: false; problems: string[] };

/** Champs où une entrée peut tomber (D476) ; partout ailleurs, citer une facultative refuse l'action (D477). */
const DROPPABLE_FIELDS = ['add_dirs', 'allowedTools'] as const;

/** Valeur facultative citée dans un champ où son entrée ne peut pas tomber (D477), qu'elle soit réglée ou non. */
function facultativeProblem(scope: StationScope, space: string, name: string): string | null {
  if (space !== 'poste' || !scope.declared.get(name)?.facultative) return null;
  return `{{poste.${name}}} : valeur facultative, permise seulement dans ${DROPPABLE_FIELDS.join(' et ')}, où son entrée tombe si elle n'est pas réglée`;
}

/** Nom d'une valeur qui fait tomber une entrée : `os.runs` pour une valeur de l'OS, distinct d'une valeur de poste `runs`. */
function omittedName(space: string, name: string): string {
  return space === 'os' ? `os.${name}` : name;
}

/** Résultat d'une entrée : problèmes d'abord, puis l'entrée qui tombe, puis le texte substitué. */
function settle(text: string, problems: string[], omitted: string[]): Substituted {
  if (problems.length > 0) return { ok: false, problems: [...new Set(problems)] };
  if (omitted.length > 0) return { ok: true, text: null, omitted: [...new Set(omitted)] };
  return { ok: true, text };
}

/** Substitution libre dans un texte (règle d'outil ou argument) ; la forme rendue dépend du champ (D440). */
function substituteInline(text: string, scope: StationScope, render: (value: string) => string, droppable: boolean): Substituted {
  const problems: string[] = [];
  const omitted: string[] = [];
  const out = text.replace(REFERENCE, (_match, space: string, name: string) => {
    const forbidden = droppable ? null : facultativeProblem(scope, space, name);
    if (forbidden !== null) {
      problems.push(forbidden);
      return '';
    }
    const value = resolveReference(scope, space, name);
    if (!value.ok) {
      if (value.omitted && droppable) omitted.push(omittedName(space, name));
      else problems.push(value.problem);
      return '';
    }
    return render(value.path);
  });
  if (problems.length === 0 && hasStationReference(out)) problems.push('{{poste.…}} mal formé');
  return settle(out, problems, omitted);
}

export function substituteRule(rule: string, scope: StationScope): Substituted {
  // Référence entre les parenthèses d'une règle `Outil(…)` seulement : hors d'elles, la valeur serait un nom d'outil.
  const head = RULE_HEAD.exec(rule);
  if (head === null || !STRICT_RULE.test(rule) || hasStationReference(rule.slice(0, head[0].length))) {
    return { ok: false, problems: [`« ${rule.slice(0, 80)} » : {{poste.…}} seulement entre les parenthèses d'une règle Outil(…)`] };
  }
  const platform = scope.env.platform;
  const render = PATH_RULE.test(rule) ? (value: string) => toRulePath(value, platform) : (value: string) => toSlashPath(value, platform);
  // Une règle d'allowedTools ne fait qu'accorder : la retirer ne peut que restreindre le run (ADR-0006).
  return substituteInline(rule, scope, render, true);
}

export function substituteArg(arg: string, scope: StationScope): Substituted {
  return substituteInline(arg, scope, (value) => toSlashPath(value, scope.env.platform), false);
}

/**
 * Champ de chemin : `{{poste.nom}}` en tête, suivi au plus d'un suffixe relatif ; rend le chemin résolu. `droppable` :
 * entrée d'`add_dirs`, qui tombe si la facultative citée n'est pas réglée (D476).
 */
export function substitutePath(entry: string, scope: StationScope, droppable = false): Substituted {
  const match = PATH_REFERENCE.exec(entry.trim());
  if (match === null) return { ok: false, problems: ['{{poste.…}} ou {{os.…}} doit ouvrir le chemin, suivi au plus d\'un chemin relatif'] };
  const [, space, name, suffix] = match;
  if (suffix !== '' && !/^[\\/]/.test(suffix)) return { ok: false, problems: [`« ${entry.slice(0, 80)} » : le suffixe commence par / ou \\`] };
  const rest = suffix.replace(/^[\\/]+/, '').replace(/[\\/]+$/, '');
  if (rest !== '') {
    const problem = relativeProblem(rest);
    if (problem !== null) return { ok: false, problems: [`« ${entry.slice(0, 80)} » : suffixe refusé (${problem})`] };
  }
  const forbidden = droppable ? null : facultativeProblem(scope, space, name);
  if (forbidden !== null) return { ok: false, problems: [forbidden] };
  const value = resolveReference(scope, space, name);
  if (!value.ok) return value.omitted && droppable ? { ok: true, text: null, omitted: [omittedName(space, name)] } : { ok: false, problems: [value.problem] };
  const api = scope.env.platform === 'win32' ? path.win32 : path.posix;
  return { ok: true, text: rest === '' ? value.path : api.join(value.path, ...rest.split(/[\\/]/)) };
}

/** Référence `{{poste.nom}}` qui ouvre une entrée d'`outputs`, suivie de `/` (ou `\`) et du glob. */
const OUTPUT_REFERENCE = /^\{\{\s*poste\.([^{}\s]*)\s*\}\}[\\/](.*)$/s;

/**
 * Entrée d'`outputs` qui cite une valeur de poste (#250) : `{{poste.nom}}/glob`. La valeur est la racine, le glob reste
 * relatif à elle ; rien n'est substitué dans le texte, le glob ne devient jamais un chemin absolu. Le glob suit les
 * règles de R14 (ni chemin absolu, ni `..`) et refuse en plus `:` (lettre de lecteur, flux alterné), segment vide ou
 * `.`, gabarit, caractère de contrôle.
 */
export function substituteOutputRoot(entry: string, scope: StationScope): { ok: true; root: OutputRoot } | { ok: false; problems: string[] } {
  const shown = entry.slice(0, 80);
  const match = OUTPUT_REFERENCE.exec(entry.trim());
  if (match === null) {
    return { ok: false, problems: [`« ${shown} » : {{poste.nom}} doit ouvrir l'entrée d'outputs, suivi de / et d'un glob relatif`] };
  }
  const [, name, rest] = match;
  const glob = rest.replace(/\\/g, '/');
  const bad = glob === '' ? 'glob vide' : glob.split('/').some((part) => part === '' || part === '.' || part === '..')
    ? 'segment vide, . ou .. refusé'
    : glob.includes(':') ? 'lettre de lecteur ou flux alterné refusé'
      : glob.includes('{{') || glob.includes('}}') || CONTROL.test(glob) ? 'gabarit ou caractère de contrôle refusé' : null;
  if (bad !== null) return { ok: false, problems: [`« ${shown} » : glob relatif à la valeur attendu (${bad})`] };
  const forbidden = facultativeProblem(scope, 'poste', name);
  if (forbidden !== null) return { ok: false, problems: [forbidden] };
  const value = resolveOutputRoot(scope, name);
  if (!value.ok) return { ok: false, problems: [value.problem] };
  return { ok: true, root: { root: value.path, glob } };
}

/** Champs d'une action où `{{poste.…}}` est permis (D438), et leur mode. */
const INLINE_RULE_FIELDS = new Set(['allowedTools']);
const INLINE_ARG_FIELDS = new Set(['args']);
const PATH_FIELDS = new Set(['add_dirs', 'skill_file', 'prompt_file', 'command']);
const SCRIPT_FIELDS = new Set(['command', 'args']);
export const STATION_FIELDS = ['allowedTools', 'add_dirs', 'outputs', 'skill_file', 'prompt_file', 'command', 'args', 'prepare.command', 'prepare.args'] as const;

export interface StationIssue {
  field: string;
  node: unknown;
  message: string;
  /** Valeur pas encore en place (#227) : l'installation la règle ; toute autre erreur est une faute à corriger. */
  pending?: true;
}

/** Toute chaîne d'un nœud (récursif) qui porte une référence : refusée hors des champs permis. */
function scanForbidden(node: unknown, field: string, issues: StationIssue[], message?: string): void {
  if (isScalar(node)) {
    if (typeof node.value === 'string' && hasStationReference(node.value)) {
      issues.push({ field, node, message: message ?? `{{poste.…}} interdit dans ${field} (champs permis : ${STATION_FIELDS.join(', ')})` });
    }
  } else if (isMap(node)) {
    for (const pair of node.items as Pair[]) scanForbidden(pair.value, field, issues, message);
  } else if (isSeq(node)) {
    for (const item of node.items) scanForbidden(item, field, issues, message);
  }
}

/** Entrée retirée d'une action (#231, D476) : champ, texte tel qu'écrit, facultatives non réglées qu'elle cite. */
export interface StationOmission {
  field: (typeof DROPPABLE_FIELDS)[number];
  entry: string;
  names: string[];
}

/**
 * Remplace un scalaire texte qui porte une référence ; signale chaque problème. Rend les facultatives non réglées si
 * l'entrée tombe (seul l'appelant d'une liste peut la retirer), null sinon.
 */
function apply(node: unknown, field: string, issues: StationIssue[], substitute: (text: string) => Substituted): { omitted: string[] } | null {
  if (!isScalar(node) || typeof node.value !== 'string' || !hasStationReference(node.value)) return null;
  const result = substitute(node.value);
  if (!result.ok) {
    for (const message of result.problems) issues.push({ field, node, message });
    return null;
  }
  if (result.text === null) return { omitted: result.omitted };
  node.value = result.text;
  return null;
}

/**
 * `outputs` (#250) : les entrées à valeur de poste quittent la liste pour devenir des racines (`outputRoots`) ; les autres
 * restent, telles qu'écrites, pour le contrôle de R14. Une entrée refusée reste en place : l'action est refusée.
 */
function applyOutputRoots(node: unknown, issues: StationIssue[], scope: StationScope, roots: OutputRoot[]): void {
  if (!isSeq(node)) {
    scanForbidden(node, 'outputs', issues, 'outputs : une entrée qui cite une valeur de poste s\'écrit dans une liste');
    return;
  }
  const kept: unknown[] = [];
  for (const item of node.items) {
    if (!isScalar(item) || typeof item.value !== 'string' || !hasStationReference(item.value)) {
      kept.push(item);
      continue;
    }
    const result = substituteOutputRoot(item.value, scope);
    if (result.ok) roots.push(result.root);
    else {
      for (const message of result.problems) issues.push({ field: 'outputs', node: item, message });
      kept.push(item);
    }
  }
  if (kept.length !== node.items.length) node.items = kept;
}

function applySeqOrScalar(
  node: unknown, field: string, issues: StationIssue[], substitute: (text: string) => Substituted, omissions?: StationOmission[],
): void {
  if (isSeq(node)) {
    // Entrées qui tombent (D476) : retirées de la liste, rien n'est mis à leur place.
    const kept: unknown[] = [];
    for (const item of node.items) {
      const entry = isScalar(item) ? String(item.value) : '';
      const dropped = apply(item, field, issues, substitute);
      if (dropped === null) kept.push(item);
      else if (omissions !== undefined) omissions.push({ field: field as StationOmission['field'], entry, names: dropped.omitted });
      // Sans liste d'omissions, rien ne peut tomber : jamais d'entrée gardée avec son texte brut.
      else issues.push({ field, node: item, message: `${field} : valeur facultative non réglée, entrée non retirable` });
    }
    if (kept.length !== node.items.length) node.items = kept;
  } else if (apply(node, field, issues, substitute) !== null) {
    // Champ écrit en texte seul : rien à retirer sans changer sa forme ; il sera refusé comme liste attendue.
    issues.push({ field, node, message: `${field} : une entrée qui cite une valeur facultative s'écrit dans une liste` });
  }
}

/**
 * Substitue en place les références des champs permis d'une action (nœuds YAML d'un document lu pour ce chargement) et
 * refuse celles des autres champs. Rend les problèmes, dont un seul suffit à refuser l'action (D443), et les entrées
 * retirées parce qu'une facultative n'est pas réglée (#231, D476). Une action sans référence n'est pas touchée (D445).
 */
export function applyStationValues(map: YAMLMap, scope: StationScope): { issues: StationIssue[]; omissions: StationOmission[]; outputRoots: OutputRoot[] } {
  const issues: StationIssue[] = [];
  const omissions: StationOmission[] = [];
  const outputRoots: OutputRoot[] = [];
  // `command` et `args` d'une action script, `prepare` d'une action claude : ailleurs, ces clés sont étrangères au
  // runner et une référence y est refusée comme dans tout autre champ.
  const runnerNode: unknown = map.get('runner', true);
  const runner = isScalar(runnerNode) && typeof runnerNode.value === 'string' ? runnerNode.value.trim() : undefined;
  for (const pair of map.items as Pair[]) {
    const key = isScalar(pair.key) ? String(pair.key.value) : '';
    const value: unknown = pair.value;
    const scriptOnly = SCRIPT_FIELDS.has(key) && runner !== 'script';
    if (INLINE_RULE_FIELDS.has(key)) applySeqOrScalar(value, key, issues, (text) => substituteRule(text, scope), omissions);
    else if (scriptOnly) scanForbidden(value, key, issues);
    else if (INLINE_ARG_FIELDS.has(key)) applySeqOrScalar(value, key, issues, (text) => substituteArg(text, scope));
    else if (key === 'add_dirs') applySeqOrScalar(value, key, issues, (text) => substitutePath(text, scope, true), omissions);
    else if (key === 'outputs') applyOutputRoots(value, issues, scope, outputRoots);
    else if (PATH_FIELDS.has(key)) applySeqOrScalar(value, key, issues, (text) => substitutePath(text, scope));
    else if (key === 'prepare' && isMap(value) && runner === 'claude') {
      for (const sub of value.items as Pair[]) {
        const subKey = isScalar(sub.key) ? String(sub.key.value) : '';
        if (subKey === 'command') apply(sub.value, 'prepare.command', issues, (text) => substitutePath(text, scope));
        else if (subKey === 'args') applySeqOrScalar(sub.value, 'prepare.args', issues, (text) => substituteArg(text, scope));
        else scanForbidden(sub.value, `prepare.${subKey}`, issues);
      }
    } else scanForbidden(value, key, issues);
  }
  // Une erreur reprend tel quel le problème de sa valeur : celles des valeurs pas encore en place sont marquées.
  const pending = new Set([...scope.cache.values()].flatMap((value) => (!value.ok && value.pending ? [value.problem] : [])));
  for (const issue of issues) if (pending.has(issue.message)) issue.pending = true;
  return { issues, omissions, outputRoots };
}

/** Forme de la clé `poste` de `config.yaml` (D439) : seule la forme ; le type et l'existence attendent le registre. */
export function parseStationConfig(value: unknown): { ok: true; value: StationConfig } | { ok: false; reason: string } {
  const reason = `table fournisseur: { nom: chemin } attendue, ${MAX_STATION_PROVIDERS} fournisseurs et ${MAX_STATION_VALUES} valeurs par fournisseur au plus`;
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return { ok: false, reason };
  const entries = Object.entries(value as Record<string, unknown>);
  if (entries.length > MAX_STATION_PROVIDERS) return { ok: false, reason };
  const out: StationConfig = {};
  for (const [provider, values] of entries) {
    if (provider.trim() === '' || provider.length > 100 || CONTROL.test(provider)) return { ok: false, reason };
    // Clés d'Object.prototype refusées : `__proto__` remplacerait le prototype de la table au lieu d'y créer une clé.
    if (['__proto__', 'constructor', 'prototype'].includes(provider)) return { ok: false, reason: `nom de fournisseur « ${provider} » refusé` };
    if (values === null) continue;
    if (typeof values !== 'object' || Array.isArray(values)) return { ok: false, reason };
    const items = Object.entries(values as Record<string, unknown>);
    if (items.length > MAX_STATION_VALUES) return { ok: false, reason };
    const table: Record<string, string> = {};
    for (const [name, raw] of items) {
      if (!STATION_NAME_PATTERN.test(name)) return { ok: false, reason: `nom de valeur « ${name.slice(0, 40)} » refusé (une lettre puis lettres et chiffres)` };
      if (raw === null) continue;
      if (typeof raw !== 'string' || raw.trim() === '' || raw.length > MAX_STATION_VALUE_LENGTH || /[\r\n]/.test(raw)) {
        return { ok: false, reason: `poste.${provider.slice(0, 40)}.${name} : chemin d'une ligne, ${MAX_STATION_VALUE_LENGTH} caractères au plus` };
      }
      table[name] = raw.trim();
    }
    out[provider] = table;
  }
  return { ok: true, value: out };
}
